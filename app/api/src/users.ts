import type { Db } from "./db/db.ts";

/** The userInfo call failed or answered for another subject; handlers map it to 502. */
export class UserInfoError extends Error {
  override name = "UserInfoError";
}

/** Returns the caller's `app.users.id`, creating the row on the caller's first request. */
export async function ensureUserId(
  db: Db,
  caller: { sub: string; accessToken: string },
  userInfo: (accessToken: string) => Promise<{ sub: string; email: string }>,
): Promise<string> {
  const existing = await db.query<{ id: string }>("SELECT id FROM app.users WHERE sub = :sub", {
    sub: caller.sub,
  });
  const found = existing[0];
  if (found !== undefined) return found.id;

  let info: { sub: string; email: string };
  try {
    info = await userInfo(caller.accessToken);
  } catch (error) {
    throw new UserInfoError("The userInfo call failed", { cause: error });
  }
  if (info.sub !== caller.sub) throw new UserInfoError("The userInfo sub differs from the token's sub");

  const rows = await db.query<{ id: string }>(
    "INSERT INTO app.users (sub, email) VALUES (:sub, :email) " +
      "ON CONFLICT (sub) DO UPDATE SET email = EXCLUDED.email RETURNING id",
    { sub: caller.sub, email: info.email },
  );
  const row = rows[0];
  if (row === undefined) throw new Error("The upsert returned no row");
  return row.id;
}
