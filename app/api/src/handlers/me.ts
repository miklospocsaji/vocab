import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import type { Db } from "../db/db.ts";

export interface MeResult extends APIGatewayProxyStructuredResultV2 {
  readonly statusCode: 200 | 502 | 500;
  readonly headers: Record<string, string>;
  readonly body: string;
}

export function getMe(
  _db: Db,
  _caller: { sub: string; accessToken: string },
  _userInfo: (accessToken: string) => Promise<{ sub: string; email: string }>,
): Promise<MeResult> {
  return Promise.reject(new Error("not implemented"));
}

export function handler(_event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<MeResult> {
  return Promise.reject(new Error("not implemented"));
}
