import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "../src/AuthProvider.tsx";
import type { AuthClient, CreateAuthClient } from "../src/auth.ts";
import { Trajectories } from "../src/Trajectories.tsx";

const API = "https://api.example.invalid";
const CONFIG = {
  issuerUrl: "https://cognito-idp.eu-central-1.amazonaws.com/pool-1",
  clientId: "client-1",
  cognitoDomain: "vocab-test.auth.eu-central-1.amazoncognito.com",
};

const T1 = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "English reading",
  foreignLanguage: "en",
  ownLanguage: "hu",
  createdAt: "2026-01-01T10:00:00.000Z",
};
const T2 = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "German reading",
  foreignLanguage: "de",
  ownLanguage: "hu",
  createdAt: "2026-01-02T10:00:00.000Z",
};

function makeClient() {
  return {
    getUser: vi.fn(() => Promise.resolve({ access_token: "tok-1", expired: false })),
    signinRedirect: vi.fn(() => Promise.resolve()),
    signinCallback: vi.fn(() => Promise.resolve(undefined)),
    signinSilent: vi.fn(() => Promise.resolve(null)),
    signoutRedirect: vi.fn(() => Promise.resolve()),
    removeUser: vi.fn(() => Promise.resolve()),
    events: { addSilentRenewError: vi.fn(() => () => undefined) },
  };
}

function Gate(): ReactNode {
  const auth = useAuth();
  return auth.state === "signed-in" ? <Trajectories /> : null;
}

const json = (body: unknown, status: number) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

function routedFetch(opts: {
  list: unknown[];
  post?: () => Promise<Response>;
}) {
  const fetch = vi.fn<typeof globalThis.fetch>((input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.endsWith("/config.json")) return json(CONFIG, 200);
    if (url.endsWith("/me")) return json({ userId: "u", email: "a@b.co" }, 200);
    if (url.endsWith("/trajectories")) {
      if (init?.method === "POST") return (opts.post ?? (() => json({}, 500)))();
      return json({ trajectories: opts.list }, 200);
    }
    return json({ status: "ok", database: "ok", commit: "abc" }, 200);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function renderIt() {
  render(
    <AuthProvider createClient={(() => makeClient() as unknown as AuthClient) satisfies CreateAuthClient}>
      <Gate />
    </AuthProvider>,
  );
}

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Trajectories", () => {
  it("Scenario: Signed-in user sees their trajectories", async () => {
    routedFetch({ list: [T1, T2] });
    renderIt();
    expect(await screen.findByRole("heading", { name: "Trajectories" })).toBeInTheDocument();
    const items = await screen.findAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("English reading");
    expect(items[0]).toHaveTextContent("English → Hungarian");
    expect(items[1]).toHaveTextContent("German reading");
    expect(items[1]).toHaveTextContent("German → Hungarian");
  });

  it("Scenario: Empty list shows a message", async () => {
    routedFetch({ list: [] });
    renderIt();
    expect(await screen.findByText("No trajectories yet")).toBeInTheDocument();
  });

  it("Scenario: Own language defaults to Hungarian", async () => {
    routedFetch({ list: [] });
    renderIt();
    const select = await screen.findByLabelText("Your language");
    expect(within(select).getByRole("option", { name: "Hungarian", selected: true })).toBeInTheDocument();
  });

  it("Scenario: Created trajectory appears without a reload", async () => {
    const fetch = routedFetch({ list: [], post: () => json(T2, 201) });
    renderIt();
    await screen.findByText("No trajectories yet");
    await userEvent.selectOptions(screen.getByLabelText("Foreign language"), "de");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByText("German reading")).toBeInTheDocument();
    const post = fetch.mock.calls.find(([, init]) => init?.method === "POST");
    expect(post).toBeDefined();
    const body = JSON.parse(post?.[1]?.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({ foreignLanguage: "de", ownLanguage: "hu" });
    expect(new Headers(post?.[1]?.headers).get("authorization")).toBe("Bearer tok-1");
  });

  it("Scenario: Refused create shows the API's message", async () => {
    routedFetch({
      list: [],
      post: () => json({ message: "You already have a trajectory named Books" }, 409),
    });
    renderIt();
    await screen.findByText("No trajectories yet");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("You already have a trajectory named Books");
  });
});
