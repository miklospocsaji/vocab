import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { BROWSE_MESSAGES, TrajectoryDetailResponse } from "@vocab/contracts";
import { getTrajectoryDetail } from "../browse.ts";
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
