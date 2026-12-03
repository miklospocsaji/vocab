export class UserInfoError extends Error {}

export function fetchUserInfo(
  _url: string,
  _accessToken: string,
  _fetchFn?: typeof fetch,
): Promise<{ sub: string; email: string }> {
  return Promise.reject(new Error("not implemented"));
}
