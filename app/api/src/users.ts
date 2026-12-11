import type { Db } from "./db/db.ts";

/** Returns the caller's `app.users.id`, creating the row on the caller's first request. */
export function ensureUserId(
  _db: Db,
  _caller: { sub: string; accessToken: string },
  _userInfo: (accessToken: string) => Promise<{ sub: string; email: string }>,
): Promise<string> {
  return Promise.reject(new Error("not implemented"));
}
