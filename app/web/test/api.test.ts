import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "../src/api.ts";

type FetchMe = (accessToken: string, signal?: AbortSignal) => Promise<unknown>;

function getFetchMe(): FetchMe {
  const candidate = (api as Record<string, unknown>)["fetchMe"];
  if (typeof candidate !== "function") throw new Error("fetchMe is not implemented");
  return candidate as FetchMe;
}

function headerOf(init: RequestInit | undefined, name: string): string | null {
  return new Headers(init?.headers).get(name);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api", () => {
  it("Scenario: API calls carry the bearer token", async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(
        new Response(
          JSON.stringify({ userId: "6f1c2b0e-8d3a-4c55-9a43-1f2b3c4d5e6f", email: "a@b.co" }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    });
    await getFetchMe()("token-123");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toMatch(/\/me$/);
    expect(headerOf(calls[0]?.init, "authorization")).toBe("Bearer token-123");
  });

  it("Scenario: Health call carries no token", async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const body = url.endsWith("/health")
        ? { database: "ok" }
        : { userId: "6f1c2b0e-8d3a-4c55-9a43-1f2b3c4d5e6f", email: "a@b.co" };
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    });
    // A signed-in app makes authenticated calls too; the health call must stay token-free.
    await getFetchMe()("token-123");
    await api.fetchHealth();
    const health = calls.find((c) => c.url.endsWith("/health"));
    expect(health).toBeDefined();
    expect(headerOf(health?.init, "authorization")).toBeNull();
    const me = calls.find((c) => c.url.endsWith("/me"));
    expect(headerOf(me?.init, "authorization")).toBe("Bearer token-123");
  });
});
