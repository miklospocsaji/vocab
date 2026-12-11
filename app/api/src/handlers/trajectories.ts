import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import {
  CreateTrajectoryRequest,
  LANGUAGE_NAMES,
  RenameTrajectoryRequest,
  TrajectoryListResponse,
} from "@vocab/contracts";
import { createDataApiDb, dataApiConfigFromEnv } from "../db/data-api.ts";
import type { Db } from "../db/db.ts";
import {
  createTrajectory,
  deleteTrajectory,
  listTrajectories,
  renameTrajectory,
} from "../trajectories.ts";
import { fetchUserInfo } from "../userinfo.ts";
import { ensureUserId, UserInfoError } from "../users.ts";

// The trajectory routes (change add-create-list-rename-and-delete), one Lambda dispatching on
// the route key.

export interface TrajectoriesResult extends APIGatewayProxyStructuredResultV2 {
  readonly statusCode: number;
  readonly headers: Record<string, string>;
  readonly body: string;
}

const HEADERS = { "content-type": "application/json", "cache-control": "no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(statusCode: number, value: unknown): TrajectoriesResult {
  return { statusCode, headers: HEADERS, body: JSON.stringify(value) };
}

function error(statusCode: number, message: string): TrajectoriesResult {
  return json(statusCode, { message });
}

function parseBody(body: string | undefined): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(body ?? "") as unknown };
  } catch {
    return { ok: false };
  }
}

export async function handleTrajectories(
  db: Db,
  caller: { sub: string; accessToken: string },
  userInfo: (accessToken: string) => Promise<{ sub: string; email: string }>,
  request: { routeKey: string; id?: string; body?: string },
): Promise<TrajectoriesResult> {
  try {
    const userId = await ensureUserId(db, caller, userInfo);
    const { id } = request;
    switch (request.routeKey) {
      case "GET /trajectories":
        return json(200, TrajectoryListResponse.parse({ trajectories: await listTrajectories(db, userId) }));
      case "POST /trajectories": {
        const raw = parseBody(request.body);
        if (!raw.ok) return error(400, "The request body must be JSON");
        const parsed = CreateTrajectoryRequest.safeParse(raw.value);
        if (!parsed.success) return error(400, parsed.error.issues[0]?.message ?? "Invalid request");
        const { foreignLanguage, ownLanguage } = parsed.data;
        const name =
          parsed.data.name ?? `${LANGUAGE_NAMES[foreignLanguage]} → ${LANGUAGE_NAMES[ownLanguage]}`;
        const created = await createTrajectory(db, userId, { foreignLanguage, ownLanguage, name });
        return "kind" in created ? error(409, created.message) : json(201, created);
      }
      case "PATCH /trajectories/{id}": {
        const raw = parseBody(request.body);
        if (!raw.ok) return error(400, "The request body must be JSON");
        if (
          typeof raw.value === "object" &&
          raw.value !== null &&
          ("foreignLanguage" in raw.value || "ownLanguage" in raw.value)
        ) {
          return error(400, "The languages of a trajectory cannot change");
        }
        const parsed = RenameTrajectoryRequest.safeParse(raw.value);
        if (!parsed.success) return error(400, parsed.error.issues[0]?.message ?? "Invalid request");
        if (id === undefined || !UUID.test(id)) return error(404, "Trajectory not found");
        const renamed = await renameTrajectory(db, userId, id, parsed.data.name);
        if ("kind" in renamed) {
          return renamed.kind === "conflict" ? error(409, renamed.message) : error(404, "Trajectory not found");
        }
        return json(200, renamed);
      }
      case "DELETE /trajectories/{id}": {
        if (id === undefined || !UUID.test(id)) return error(404, "Trajectory not found");
        if (!(await deleteTrajectory(db, userId, id))) return error(404, "Trajectory not found");
        return { statusCode: 204, headers: HEADERS, body: "" };
      }
      default:
        return error(404, "Not found");
    }
  } catch (cause) {
    if (cause instanceof UserInfoError) {
      console.error("The userInfo call failed", cause);
      return error(502, "user info unavailable");
    }
    console.error("Unexpected error", cause);
    return error(500, "internal error");
  }
}

// Built once per container, on the first request.
let db: Db | undefined;

export async function handler(event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<TrajectoriesResult> {
  db ??= createDataApiDb(dataApiConfigFromEnv(process.env));
  const sub = event.requestContext.authorizer.jwt.claims["sub"];
  const header = event.headers["authorization"] ?? "";
  const accessToken = header.replace(/^Bearer /i, "");
  const url = process.env["USERINFO_URL"] ?? "";
  if (typeof sub !== "string" || sub === "") return error(500, "internal error");
  const request: { routeKey: string; id?: string; body?: string } = { routeKey: event.routeKey };
  const id = event.pathParameters?.["id"];
  if (id !== undefined) request.id = id;
  if (event.body !== undefined) {
    request.body = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
  }
  return handleTrajectories(db, { sub, accessToken }, (token) => fetchUserInfo(url, token), request);
}
