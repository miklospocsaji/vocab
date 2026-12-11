import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import type { Db } from "../db/db.ts";

export interface TrajectoriesResult extends APIGatewayProxyStructuredResultV2 {
  readonly statusCode: number;
  readonly headers: Record<string, string>;
  readonly body: string;
}

export function handleTrajectories(
  _db: Db,
  _caller: { sub: string; accessToken: string },
  _userInfo: (accessToken: string) => Promise<{ sub: string; email: string }>,
  _request: { routeKey: string; id?: string; body?: string },
): Promise<TrajectoriesResult> {
  return Promise.reject(new Error("not implemented"));
}

export function handler(_event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<TrajectoriesResult> {
  return Promise.reject(new Error("not implemented"));
}
