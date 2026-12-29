import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { AuthProvider } from "../src/AuthProvider.tsx";
import type { AuthClient, CreateAuthClient } from "../src/auth.ts";

const API = "https://api.example.invalid";
const CONFIG = {
  issuerUrl: "https://cognito-idp.eu-central-1.amazonaws.com/pool-1",
  clientId: "client-1",
  cognitoDomain: "vocab-test.auth.eu-central-1.amazoncognito.com",
};
const USER_ID = "6f1c2b0e-8d3a-4c55-9a43-1f2b3c4d5e6f";

type FakeUser = { access_token: string; expired: boolean };

function makeClient(opts: { user?: FakeUser; silent?: () => Promise<FakeUser | null> } = {}) {
  return {
    getUser: vi.fn(() => Promise.resolve(opts.user ?? null)),
    signinRedirect: vi.fn(() => Promise.resolve()),
    signinCallback: vi.fn(() => Promise.resolve(undefined)),
    signinSilent: vi.fn(opts.silent ?? (() => Promise.resolve(null))),
    signoutRedirect: vi.fn(() => Promise.resolve()),
    removeUser: vi.fn(() => Promise.resolve()),
    events: { addSilentRenewError: vi.fn(() => () => undefined) },
  };
}

function renderApp(client: ReturnType<typeof makeClient> = makeClient()) {
  const created = vi.fn((_settings: unknown) => client as unknown as AuthClient);
  render(
    <MemoryRouter>
      <AuthProvider createClient={created as unknown as CreateAuthClient}>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  return created;
}

function stubFetch(answer: () => Promise<Response>) {
  const fetch = vi.fn<typeof globalThis.fetch>(answer);
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const json = (body: unknown, status: number) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

/** Routes /config.json, /me and /health. */
function routedFetch() {
  const fetch = vi.fn<typeof globalThis.fetch>((input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.endsWith("/config.json")) return json(CONFIG, 200);
    if (url.endsWith("/me")) return json({ userId: USER_ID, email: "a@b.co" }, 200);
    return json({ status: "ok", database: "ok", commit: "abc123" }, 200);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

/** Waits for the signed-in page and opens the header's "Account" menu. */
async function openAccountMenu() {
  await userEvent.click(await screen.findByRole("button", { name: "Account" }));
}

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("App", () => {
  it("Scenario: Shows checking first", () => {
    stubFetch(() => new Promise<Response>(() => undefined));
    renderApp();
    expect(screen.getByRole("heading", { name: "Kindle Vocab" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("checking");
  });

  it("Scenario: Shows ok for a healthy response", async () => {
    const fetch = stubFetch(() => json({ status: "ok", database: "ok", commit: "abc123" }, 200));
    renderApp();
    expect(await screen.findByText("ok")).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith(`${API}/health`, expect.anything());
  });

  it("Scenario: Shows unavailable for a 503", async () => {
    stubFetch(() => json({ status: "ok", database: "unavailable", commit: "abc123" }, 503));
    renderApp();
    expect(await screen.findByText("unavailable")).toBeInTheDocument();
  });

  it("Scenario: Shows unavailable for a network error", async () => {
    stubFetch(() => Promise.reject(new TypeError("Failed to fetch")));
    renderApp();
    expect(await screen.findByText("unavailable")).toBeInTheDocument();
  });

  it("Scenario: Shows unavailable for a response that fails HealthResponse", async () => {
    stubFetch(() => json({ status: "ok", database: "maybe" }, 200));
    renderApp();
    expect(await screen.findByText("unavailable")).toBeInTheDocument();
  });

  it("Scenario: Signed-out visitor sees name, health and sign-in button", async () => {
    routedFetch();
    renderApp();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
    });
    expect(screen.getByRole("heading", { name: "Kindle Vocab" })).toBeInTheDocument();
    expect(screen.getByText("Practise the words you looked up on your Kindle.")).toBeInTheDocument();
    expect(await screen.findByText("ok")).toBeInTheDocument();
    expect(screen.queryByText("Account")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
    expect(screen.queryByText(/@/)).not.toBeInTheDocument();
  });

  it("Scenario: Signed-in user sees email from GET /me", async () => {
    routedFetch();
    renderApp(makeClient({ user: { access_token: "tok-1", expired: false } }));
    await openAccountMenu();
    expect(screen.getByText("a@b.co")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign in" })).not.toBeInTheDocument();
  });

  it("Scenario: Sign out ends the Cognito session", async () => {
    routedFetch();
    const client = makeClient({ user: { access_token: "tok-1", expired: false } });
    renderApp(client);
    await openAccountMenu();
    expect(client.signoutRedirect).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    // That signing out also removes the browser session is proven in auth.test.ts.
    expect(client.signoutRedirect).toHaveBeenCalledTimes(1);
    expect(client.signoutRedirect).toHaveBeenCalledWith({
      extraQueryParams: { client_id: CONFIG.clientId, logout_uri: window.location.origin },
    });
  });

  it("Scenario: Expired token is renewed without user action", async () => {
    const fetch = routedFetch();
    const client = makeClient({
      user: { access_token: "old", expired: true },
      silent: () => Promise.resolve({ access_token: "new-tok", expired: false }),
    });
    renderApp(client);
    // Only a signed-in user gets the trajectory list.
    expect(await screen.findByRole("heading", { name: "Trajectories" })).toBeInTheDocument();
    expect(client.signinSilent).toHaveBeenCalled();
    const meCall = fetch.mock.calls.find(([u]) => (typeof u === "string" ? u : "").endsWith("/me"));
    expect(new Headers(meCall?.[1]?.headers).get("authorization")).toBe("Bearer new-tok");
    expect(screen.queryByRole("button", { name: "Sign in" })).not.toBeInTheDocument();
    expect(client.signinRedirect).not.toHaveBeenCalled();
    expect(client.removeUser).not.toHaveBeenCalled();
  });

  it("Scenario: Failed renewal signs the user out", async () => {
    routedFetch();
    const client = makeClient({
      user: { access_token: "old", expired: true },
      silent: () => Promise.reject(new Error("refresh token expired")),
    });
    renderApp(client);
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(client.removeUser).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
  });

  it("Scenario: Signed-out visitor sees no trajectories", async () => {
    const fetch = routedFetch();
    // A signed-in session shows the trajectories, so the absence below is not vacuous.
    const signedIn = render(
      <MemoryRouter>
        <AuthProvider
          createClient={
            (() => makeClient({ user: { access_token: "tok-1", expired: false } })) as unknown as CreateAuthClient
          }
        >
          <App />
        </AuthProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { name: "Trajectories" })).toBeInTheDocument();
    signedIn.unmount();
    fetch.mockClear();

    renderApp();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
    });
    // The sign-in page is there, and nothing of the list.
    expect(screen.getByText("Practise the words you looked up on your Kindle.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Trajectories" })).not.toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.queryByText("New trajectory")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create" })).not.toBeInTheDocument();
    const urls = fetch.mock.calls.map(([u]) => (typeof u === "string" ? u : ""));
    expect(urls.some((u) => u.endsWith("/trajectories"))).toBe(false);
  });

  it("Scenario: Web app uses settings from config.json", async () => {
    const fetch = routedFetch();
    const created = renderApp();
    await waitFor(() => {
      expect(created).toHaveBeenCalled();
    });
    expect(fetch).toHaveBeenCalledWith("/config.json", expect.anything());
    expect(created.mock.calls[0]?.[0]).toMatchObject({
      authority: CONFIG.issuerUrl,
      client_id: CONFIG.clientId,
      metadataSeed: { end_session_endpoint: `https://${CONFIG.cognitoDomain}/logout` },
    });
  });
});
