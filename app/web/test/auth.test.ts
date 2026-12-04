import { User, UserManager } from "oidc-client-ts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { authSettings, signOut } from "../src/auth.ts";

const ORIGIN = "https://test.vocab.logtion.app";
const CONFIG = {
  issuerUrl: "https://cognito-idp.eu-central-1.amazonaws.com/pool-1",
  clientId: "client-1",
  cognitoDomain: "vocab-test.auth.eu-central-1.amazoncognito.com",
};

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("signOut", () => {
  // The real UserManager, because it decides what the URL holds: it leaves client_id out when
  // the stored user has an ID token, and Cognito's /logout then ends in a 400.
  it("Scenario: Sign out ends the Cognito session", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ issuer: CONFIG.issuerUrl }), {
            headers: { "content-type": "application/json" },
          }),
        ),
      ),
    );
    const visited: string[] = [];
    const navigator = {
      prepare: () =>
        Promise.resolve({
          navigate: ({ url }: { url: string }) => {
            visited.push(url);
            return Promise.resolve({ url });
          },
          close: () => undefined,
        }),
      callback: () => Promise.resolve(),
    };
    const client = new UserManager(authSettings(CONFIG, ORIGIN), navigator);
    await client.storeUser(
      new User({
        id_token: "id-token",
        access_token: "access-token",
        token_type: "Bearer",
        profile: { sub: "sub-1", iss: CONFIG.issuerUrl, aud: CONFIG.clientId, exp: 0, iat: 0 },
      }),
    );

    await signOut(client, CONFIG, ORIGIN);

    expect(visited).toHaveLength(1);
    const url = new URL(visited[0] ?? "");
    expect(url.origin + url.pathname).toBe(`https://${CONFIG.cognitoDomain}/logout`);
    expect(url.searchParams.getAll("client_id")).toEqual([CONFIG.clientId]);
    expect(url.searchParams.getAll("logout_uri")).toEqual([ORIGIN]);
    expect(await client.getUser()).toBeNull();
  });
});
