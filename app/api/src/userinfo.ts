export class UserInfoError extends Error {}

/** Calls the pool's userInfo endpoint with the caller's access token. */
export async function fetchUserInfo(
  url: string,
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ sub: string; email: string }> {
  let response: Response;
  try {
    response = await fetchFn(url, {
      method: "GET",
      headers: { authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(5000),
    });
  } catch (error) {
    throw new UserInfoError("The userInfo call failed", { cause: error });
  }
  if (!response.ok) {
    throw new UserInfoError(`The userInfo call answered ${String(response.status)}`);
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    throw new UserInfoError("The userInfo body is not JSON", { cause: error });
  }
  const record = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const sub = record["sub"];
  const email = record["email"];
  if (typeof sub !== "string" || sub === "" || typeof email !== "string" || email === "") {
    throw new UserInfoError("The userInfo body has no sub and email");
  }
  return { sub, email };
}
