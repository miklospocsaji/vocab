import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import {
  AnswerPracticeWordRequest,
  AnswerPracticeWordResponse,
  CreatePracticeSetRequest,
  PRACTICE_MESSAGES,
  PracticeSession,
  PracticeSessionState,
  PracticeSet,
  PracticeSetListResponse,
} from "@vocab/contracts";
import type { PracticeChooser } from "@vocab/contracts";
import { randomPracticeChooser } from "../../../domain/src/index.ts";
import { createDataApiDb, dataApiConfigFromEnv } from "../db/data-api.ts";
import type { Db } from "../db/db.ts";
import { answerWord, endSession, getSession, startSession } from "../practice/sessions.ts";
import { createPracticeSet, deletePracticeSet, listPracticeSets } from "../practice/sets.ts";
import { getOwnTrajectory } from "../uploads.ts";

// The practice routes (change add-practise-a-trajectory-s-words).

export interface PracticeHandlerResult {
  readonly statusCode: number;
  readonly headers: Record<string, string>;
  readonly body: string;
}

const HEADERS = { "content-type": "application/json", "cache-control": "no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(statusCode: number, value: unknown): PracticeHandlerResult {
  return { statusCode, headers: HEADERS, body: JSON.stringify(value) };
}

function error(statusCode: number, message: string): PracticeHandlerResult {
  return json(statusCode, { message });
}

function parseBody(body: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(body) as unknown };
  } catch {
    return { ok: false };
  }
}

export interface PracticeRequest {
  routeKey: string;
  id?: string;
  setId?: string;
  sessionId?: string;
  body?: string;
}

export async function handlePractice(
  db: Db,
  caller: { sub: string },
  request: PracticeRequest,
  chooser: PracticeChooser = randomPracticeChooser,
): Promise<PracticeHandlerResult> {
  try {
    const { id, setId, sessionId } = request;
    // A session route gives one message, whichever of the trajectory, the set and the session is not found.
    const notFound = request.routeKey.includes("/practice-sessions/")
      ? PRACTICE_MESSAGES.sessionNotFound
      : PRACTICE_MESSAGES.trajectoryNotFound;
    if (id === undefined || !UUID.test(id)) return error(404, notFound);
    const trajectory = await getOwnTrajectory(db, caller.sub, id);
    if (trajectory === undefined) return error(404, notFound);
    if (request.routeKey === "GET /trajectories/{id}/practice-sets") {
      return json(200, PracticeSetListResponse.parse(await listPracticeSets(db, trajectory.id)));
    }
    if (request.routeKey === "POST /trajectories/{id}/practice-sets") {
      const raw = parseBody(request.body ?? "");
      if (!raw.ok) return error(400, "The request body must be JSON");
      const parsed = CreatePracticeSetRequest.safeParse(raw.value);
      if (!parsed.success) return error(400, parsed.error.issues[0]?.message ?? "Invalid request");
      const set = await createPracticeSet(db, trajectory.id, parsed.data, chooser);
      if (set === undefined) return error(400, PRACTICE_MESSAGES.notEnoughWords);
      return json(201, PracticeSet.parse(set));
    }
    if (request.routeKey === "DELETE /trajectories/{id}/practice-sets/{setId}") {
      if (setId === undefined || !UUID.test(setId)) return error(404, PRACTICE_MESSAGES.setNotFound);
      if (!(await deletePracticeSet(db, trajectory.id, setId))) return error(404, PRACTICE_MESSAGES.setNotFound);
      return { statusCode: 204, headers: HEADERS, body: "" };
    }
    if (request.routeKey === "POST /trajectories/{id}/practice-sets/{setId}/sessions") {
      if (setId === undefined || !UUID.test(setId)) return error(404, PRACTICE_MESSAGES.setNotFound);
      const started = await startSession(db, trajectory.id, setId, chooser);
      if (started === undefined) return error(404, PRACTICE_MESSAGES.setNotFound);
      return json(started.created ? 201 : 200, PracticeSession.parse(started.session));
    }
    if (request.routeKey === "GET /trajectories/{id}/practice-sessions/{sessionId}") {
      if (sessionId === undefined || !UUID.test(sessionId)) return error(404, notFound);
      const session = await getSession(db, trajectory.id, sessionId);
      if (session === undefined) return error(404, notFound);
      return json(200, PracticeSession.parse(session));
    }
    if (request.routeKey === "POST /trajectories/{id}/practice-sessions/{sessionId}/answers") {
      if (sessionId === undefined || !UUID.test(sessionId)) return error(404, notFound);
      const raw = parseBody(request.body ?? "");
      const parsed = AnswerPracticeWordRequest.safeParse(raw.ok ? raw.value : undefined);
      if (!parsed.success) {
        // A session the caller cannot read is not found, whatever the body says.
        const session = await getSession(db, trajectory.id, sessionId);
        return session === undefined ? error(404, notFound) : error(400, PRACTICE_MESSAGES.invalidAnswer);
      }
      const answered = await answerWord(db, trajectory.id, sessionId, parsed.data);
      if (answered === "session-not-found") return error(404, notFound);
      if (answered === "word-not-in-session") return error(400, PRACTICE_MESSAGES.wordNotInSession);
      if (answered === "ended") return error(409, PRACTICE_MESSAGES.sessionEnded);
      return json(200, AnswerPracticeWordResponse.parse(answered));
    }
    if (request.routeKey === "POST /trajectories/{id}/practice-sessions/{sessionId}/end") {
      if (sessionId === undefined || !UUID.test(sessionId)) return error(404, notFound);
      const state = await endSession(db, trajectory.id, sessionId);
      if (state === undefined) return error(404, notFound);
      return json(200, PracticeSessionState.parse(state));
    }
    return error(404, notFound);
  } catch (cause) {
    console.error("Unexpected error", cause);
    return error(500, "internal error");
  }
}

// Built once per container, on the first request.
let db: Db | undefined;

export async function handler(event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<PracticeHandlerResult> {
  db ??= createDataApiDb(dataApiConfigFromEnv(process.env));
  const sub = event.requestContext.authorizer.jwt.claims["sub"];
  if (typeof sub !== "string" || sub === "") return error(500, "internal error");
  const request: PracticeRequest = { routeKey: event.routeKey };
  for (const key of ["id", "setId", "sessionId"] as const) {
    const value = event.pathParameters?.[key];
    if (value !== undefined) request[key] = value;
  }
  if (event.body !== undefined) {
    request.body = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
  }
  return handlePractice(db, { sub }, request);
}
