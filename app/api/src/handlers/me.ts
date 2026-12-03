import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { MeResponse } from "@vocab/contracts";
import { createDataApiDb, dataApiConfigFromEnv } from "../db/data-api.ts";
import type { Db } from "../db/db.ts";
import { fetchUserInfo } from "../userinfo.ts";

// GET /me (change add-sign-in-with-cognito): the caller as an app user.

export interface MeResult extends APIGatewayProxyStructuredResultV2 {
  readonly statusCode: 200 | 502 | 500;
  readonly headers: Record<string, string>;
  readonly body: string;
}

const HEADERS = { "content-type": "application/json", "cache-control": "no-store" };

function message(statusCode: 502 | 500, text: string): MeResult {
  return { statusCode, headers: HEADERS, body: JSON.stringify({ message: text }) };
}

export async function getMe(
  db: Db,
  caller: { sub: string; accessToken: string },
  userInfo: (accessToken: string) => Promise<{ sub: string; email: string }>,
): Promise<MeResult> {
  let info: { sub: string; email: string };
  try {
    info = await userInfo(caller.accessToken);
  } catch (error) {
    console.error("The userInfo call failed", error);
    return message(502, "user info unavailable");
  }
  if (info.sub !== caller.sub) {
    console.error("The userInfo sub differs from the token's sub");
    return message(502, "user info unavailable");
  }
  try {
    const rows = await db.query<{ id: string; email: string }>(
      "INSERT INTO app.users (sub, email) VALUES (:sub, :email) " +
        "ON CONFLICT (sub) DO UPDATE SET email = EXCLUDED.email RETURNING id, email",
      { sub: caller.sub, email: info.email },
    );
    const row = rows[0];
    if (row === undefined) throw new Error("The upsert returned no row");
    const body = MeResponse.parse({ userId: row.id, email: row.email });
    return { statusCode: 200, headers: HEADERS, body: JSON.stringify(body) };
  } catch (error) {
    console.error("The users upsert failed", error);
    return message(500, "internal error");
  }
}

// Built once per container, on the first request.
let db: Db | undefined;

export async function handler(event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<MeResult> {
  db ??= createDataApiDb(dataApiConfigFromEnv(process.env));
  const sub = event.requestContext.authorizer.jwt.claims["sub"];
  const header = event.headers["authorization"] ?? "";
  const accessToken = header.replace(/^Bearer /i, "");
  const url = process.env["USERINFO_URL"] ?? "";
  if (typeof sub !== "string" || sub === "") return message(500, "internal error");
  return getMe(db, { sub, accessToken }, (token) => fetchUserInfo(url, token));
}
