import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import {
  BROWSE_MESSAGES,
  TrajectoryDetailResponse,
  WORDS_PAGE_SIZE,
  WordLookupsQuery,
  WordLookupsResponse,
  WordPageResponse,
  WordsQuery,
} from "@vocab/contracts";
import { countWords, getTrajectoryDetail, listWordLookups, listWords } from "../browse.ts";
import { createDataApiDb, dataApiConfigFromEnv } from "../db/data-api.ts";
import type { Db } from "../db/db.ts";
import { getOwnTrajectory } from "../uploads.ts";

// Browse routes (change add-browse-a-trajectory-s-words).

export interface BrowseResult {
  readonly statusCode: number;
  readonly headers: Record<string, string>;
  readonly body: string;
}

const HEADERS = { "content-type": "application/json", "cache-control": "no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(statusCode: number, value: unknown): BrowseResult {
  return { statusCode, headers: HEADERS, body: JSON.stringify(value) };
}

function error(statusCode: number, message: string): BrowseResult {
  return json(statusCode, { message });
}

export async function handleBrowse(
  db: Db,
  caller: { sub: string },
  request: { routeKey: string; rawPath: string; rawQueryString: string; id?: string },
): Promise<BrowseResult> {
  try {
    const { id } = request;
    if (id === undefined || !UUID.test(id)) return error(404, BROWSE_MESSAGES.trajectoryNotFound);
    const trajectory = await getOwnTrajectory(db, caller.sub, id);
    if (trajectory === undefined) return error(404, BROWSE_MESSAGES.trajectoryNotFound);
    if (request.routeKey === "GET /trajectories/{id}") {
      return json(200, TrajectoryDetailResponse.parse(await getTrajectoryDetail(db, trajectory)));
    }
    if (request.routeKey === "GET /trajectories/{id}/words") {
      const raw: Record<string, string> = {};
      for (const [key, value] of new URLSearchParams(request.rawQueryString)) raw[key] = value;
      const parsed = WordsQuery.safeParse(raw);
      if (!parsed.success) return error(400, parsed.error.issues[0]?.message ?? "Invalid query");
      const query = parsed.data;
      const total = await countWords(db, trajectory.id, query.book ?? null);
      if (query.page > Math.max(1, Math.ceil(total / WORDS_PAGE_SIZE))) {
        return error(400, BROWSE_MESSAGES.pagePastEnd);
      }
      const words = await listWords(db, trajectory.id, query);
      return json(200, WordPageResponse.parse({ words, total, page: query.page }));
    }
    if (request.routeKey === "GET /trajectories/{id}/words/{wordId}/lookups") {
      const match = /\/words\/([^/]+)\/lookups$/.exec(request.rawPath);
      if (match?.[1] === undefined) return error(404, BROWSE_MESSAGES.wordNotFound);
      let wordId: string;
      try {
        wordId = decodeURIComponent(match[1]);
      } catch {
        return error(404, BROWSE_MESSAGES.wordNotFound);
      }
      const raw: Record<string, string> = {};
      for (const [key, value] of new URLSearchParams(request.rawQueryString)) raw[key] = value;
      const parsed = WordLookupsQuery.safeParse(raw);
      if (!parsed.success) return error(400, parsed.error.issues[0]?.message ?? "Invalid query");
      const lookups = await listWordLookups(db, trajectory.id, wordId, parsed.data.book ?? null);
      if (lookups === undefined) return error(404, BROWSE_MESSAGES.wordNotFound);
      return json(200, WordLookupsResponse.parse({ lookups }));
    }
    return error(404, BROWSE_MESSAGES.trajectoryNotFound);
  } catch (cause) {
    console.error("Unexpected error", cause);
    return error(500, "internal error");
  }
}

// Built once per container, on the first request.
let db: Db | undefined;

export async function handler(event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<BrowseResult> {
  db ??= createDataApiDb(dataApiConfigFromEnv(process.env));
  const sub = event.requestContext.authorizer.jwt.claims["sub"];
  if (typeof sub !== "string" || sub === "") return error(500, "internal error");
  const request: { routeKey: string; rawPath: string; rawQueryString: string; id?: string } = {
    routeKey: event.routeKey,
    rawPath: event.rawPath,
    rawQueryString: event.rawQueryString,
  };
  const id = event.pathParameters?.["id"];
  if (id !== undefined) request.id = id;
  return handleBrowse(db, { sub }, request);
}
