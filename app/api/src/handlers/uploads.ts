import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import type { Db } from "../db/db.ts";

export interface UploadResult extends APIGatewayProxyStructuredResultV2 {
  readonly statusCode: number;
  readonly headers: Record<string, string>;
  readonly body: string;
}

export function handleUpload(
  _db: Db,
  _caller: { sub: string },
  _request: { id?: string; body: Uint8Array },
): Promise<UploadResult> {
  return Promise.reject(new Error("not implemented"));
}

export function handler(_event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<UploadResult> {
  return Promise.reject(new Error("not implemented"));
}
