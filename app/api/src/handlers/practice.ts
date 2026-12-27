import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import type { PracticeChooser } from "@vocab/contracts";
import { randomPracticeChooser } from "../../../domain/src/index.ts";
import type { Db } from "../db/db.ts";

// The practice routes (change add-practise-a-trajectory-s-words).

export interface PracticeHandlerResult {
  readonly statusCode: number;
  readonly headers: Record<string, string>;
  readonly body: string;
}

export interface PracticeRequest {
  routeKey: string;
  id?: string;
  setId?: string;
  sessionId?: string;
  body?: string;
}

export function handlePractice(
  _db: Db,
  _caller: { sub: string },
  _request: PracticeRequest,
  _chooser: PracticeChooser = randomPracticeChooser,
): Promise<PracticeHandlerResult> {
  return Promise.reject(new Error("not implemented"));
}

export function handler(_event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<PracticeHandlerResult> {
  return Promise.reject(new Error("not implemented"));
}
