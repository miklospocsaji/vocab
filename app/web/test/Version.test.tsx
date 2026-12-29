import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { AuthProvider } from "../src/AuthProvider.tsx";
import type { CreateAuthClient } from "../src/auth.ts";

const API = "https://api.example.invalid";
const CONFIG = {
  issuerUrl: "https://cognito-idp.eu-central-1.amazonaws.com/pool-1",
  clientId: "client-1",
  cognitoDomain: "vocab-test.auth.eu-central-1.amazoncognito.com",
};
const USER_ID = "6f1c2b0e-8d3a-4c55-9a43-1f2b3c4d5e6f";
const COMMIT = "3a0ec98f12d4b7e6a9c0";

function makeClient(signedIn: boolean) {
  return {
    getUser: vi.fn(() => Promise.resolve(signedIn ? { access_token: "tok-1", expired: false } : null)),
    signinRedirect: vi.fn(() => Promise.resolve()),
    signinCallback: vi.fn(() => Promise.resolve(undefined)),
    signinSilent: vi.fn(() => Promise.resolve(null)),
    signoutRedirect: vi.fn(() => Promise.resolve()),
    removeUser: vi.fn(() => Promise.resolve()),
    events: { addSilentRenewError: vi.fn(() => () => undefined) },
  };
}

function renderApp(signedIn: boolean) {
  return render(
    <MemoryRouter>
      <AuthProvider createClient={(() => makeClient(signedIn)) as unknown as CreateAuthClient}>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

/** Waits for the signed-in page and presses "Account" in its header. */
const pressAccount = async () => {
  await userEvent.click(await screen.findByRole("button", { name: "Account" }));
};

/** Renders the app for a signed-in user and opens the "Account" menu. */
async function openMenu() {
  const view = renderApp(true);
  await pressAccount();
  expect(screen.getByText("a@b.co")).toBeInTheDocument();
  return view;
}

/** Waits until the "API:" line shows exactly this health. */
const expectApi = (health: string) =>
  waitFor(() => {
    expect(screen.getByRole("status").parentElement?.textContent).toBe(`API: ${health}`);
  });

const json = (body: unknown, status: number) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

/** Routes every call; `health` answers GET /health. */
function routedFetch(health: () => Promise<Response>) {
  const fetch = vi.fn<typeof globalThis.fetch>((input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.endsWith("/config.json")) return json(CONFIG, 200);
    if (url.endsWith("/me")) return json({ userId: USER_ID, email: "a@b.co" }, 200);
    if (url.endsWith("/trajectories")) return json({ trajectories: [] }, 200);
    if (url.endsWith("/health")) return health();
    return json({}, 404);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const valid = (commit: string, database: "ok" | "unavailable" = "ok") =>
  json({ status: "ok", database, commit }, database === "ok" ? 200 : 503);

const healthCalls = (fetch: ReturnType<typeof routedFetch>) =>
  fetch.mock.calls.filter(([u]) => (typeof u === "string" ? u : "").endsWith("/health"));

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Version line", () => {
  it("Scenario: Signed-in user sees the short commit", async () => {
    routedFetch(() => valid(COMMIT));
    await openMenu();
    expect(await screen.findByText("Version: 3a0ec98")).toBeInTheDocument();
  });

  it("Scenario: Version comes from the existing health call", async () => {
    const fetch = routedFetch(() => valid(COMMIT));
    await openMenu();
    expect(await screen.findByText("Version: 3a0ec98")).toBeInTheDocument();
    await pressAccount();
    expect(screen.queryByText(/Version:/)).not.toBeInTheDocument();
    await pressAccount();
    expect(await screen.findByText("Version: 3a0ec98")).toBeInTheDocument();
    expect(healthCalls(fetch)).toHaveLength(1);
  });

  it("Scenario: Version is shown when the database is unavailable", async () => {
    routedFetch(() => valid(COMMIT, "unavailable"));
    await openMenu();
    expect(await screen.findByText("Version: 3a0ec98")).toBeInTheDocument();
    await expectApi("unavailable");
  });

  it("Scenario: Short commit is shown as it is", async () => {
    routedFetch(() => valid("abc12"));
    await openMenu();
    expect(await screen.findByText("Version: abc12")).toBeInTheDocument();
  });

  it("Scenario: No version while the health call runs", async () => {
    let answer: (r: Response) => void = () => undefined;
    routedFetch(
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    );
    await openMenu();
    await expectApi("checking");
    expect(screen.queryByText(/Version:/)).not.toBeInTheDocument();
    // Control: the line appears in the open menu once the call has answered.
    answer(await valid(COMMIT));
    expect(await screen.findByText("Version: 3a0ec98")).toBeInTheDocument();
  });

  it("Scenario: No version without a valid health response", async () => {
    // Control: a valid answer shows the line.
    routedFetch(() => valid(COMMIT));
    const control = await openMenu();
    expect(await screen.findByText("Version: 3a0ec98")).toBeInTheDocument();
    control.unmount();

    const bad: (() => Promise<Response>)[] = [
      () => json({ status: "ok", database: "ok" }, 200),
      () => json({ status: "ok", database: "maybe", commit: COMMIT }, 200),
      () => json({ error: "boom" }, 500),
      () => Promise.reject(new TypeError("Failed to fetch")),
    ];
    for (const health of bad) {
      routedFetch(health);
      const view = await openMenu();
      await expectApi("unavailable");
      expect(screen.queryByText(/Version:/)).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it("Scenario: Signed-out visitor sees no version", async () => {
    routedFetch(() => valid(COMMIT));
    renderApp(false);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
    });
    // "ok" shows that the valid answer, with its commit, has arrived.
    await expectApi("ok");
    expect(screen.getByText("Practise the words you looked up on your Kindle.")).toBeInTheDocument();
    expect(screen.queryByText(/Version:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/3a0ec98/)).not.toBeInTheDocument();
  });

  // The test DOM has no layout: this checks the inline styles; "Header fits a phone" checks the menu's stylesheet.
  it("Scenario: Version line fits a phone", async () => {
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 844);
    routedFetch(() => valid(COMMIT));
    const { container } = await openMenu();
    expect(await screen.findByText("Version: 3a0ec98")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Trajectories" })).toBeInTheDocument();
    for (const el of container.querySelectorAll<HTMLElement>("*")) {
      for (const width of [el.style.width, el.style.minWidth]) {
        if (width.endsWith("px")) expect(parseFloat(width)).toBeLessThanOrEqual(390);
      }
      expect(el.style.whiteSpace).not.toBe("nowrap");
      expect(el.scrollWidth).toBeLessThanOrEqual(390);
    }
  });
});
