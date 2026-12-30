import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { AuthProvider } from "../src/AuthProvider.tsx";
import type { AuthClient, CreateAuthClient } from "../src/auth.ts";
import { UntilWordsMoves } from "./words-address.tsx";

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

const detail = {
  trajectory: T1,
  bookCount: 1,
  wordCount: 2,
  lookupCount: 3,
  books: [{ id: "b1", title: "Project Hail Mary", wordCount: 2 }],
};

const entry = (word: string, lookupCount: number) => ({
  id: `en:${word}`,
  word,
  stem: word,
  lookupCount,
  lastLookedUpAt: Date.UTC(2021, 2, 3, 12, 0, 0),
  lastBookTitle: "Project Hail Mary",
  otherBookCount: 0,
  translated: false,
});

const WORDS = { words: [entry("propulsion", 2), entry("carapace", 1)], total: 2, translatedCount: 0, page: 1 };

const LOOKUPS = {
  lookups: [
    { id: "l2", sentence: "Second propulsion sentence.", bookTitle: "Project Hail Mary", lookedUpAt: Date.UTC(2021, 2, 2) },
    { id: "l1", sentence: "First propulsion sentence.", bookTitle: "Project Hail Mary", lookedUpAt: Date.UTC(2021, 2, 1) },
  ],
};

const TRANSLATION = {
  wordId: "en:propulsion",
  lemma: "propulsion",
  meanings: [{ partOfSpeech: "noun", translations: ["hajtómű", "meghajtás"], hint: null }],
  sentences: [
    { lookupId: "l2", meaning: 1, translation: "meghajtás" },
    { lookupId: "l1", meaning: 1, translation: "meghajtás" },
  ],
  createdAt: 1_700_000_000_000,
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

const json = (body: unknown, status: number) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

type Handlers = {
  get: () => Promise<Response>;
  post: () => Promise<Response>;
};

function routedFetch(h: Handlers) {
  const fetch = vi.fn<typeof globalThis.fetch>((input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://localhost");
    const path = url.pathname;
    if (path.endsWith("/config.json")) return json(CONFIG, 200);
    if (path.endsWith("/me")) return json({ userId: "u", email: "a@b.co" }, 200);
    if (path.endsWith("/translation")) return init?.method === "POST" ? h.post() : h.get();
    if (path.endsWith("/lookups")) return json(LOOKUPS, 200);
    if (path.endsWith("/words")) return json(WORDS, 200);
    if (path === `/trajectories/${T1.id}`) return json(detail, 200);
    if (path.endsWith("/trajectories")) return json({ trajectories: [T1] }, 200);
    return json({ status: "ok", database: "ok", commit: "abc" }, 200);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const posts = (fetch: ReturnType<typeof routedFetch>) =>
  fetch.mock.calls.filter(([input, init]) => {
    const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    return u.endsWith("/translation") && init?.method === "POST";
  });

function renderPage() {
  render(
    <MemoryRouter initialEntries={[`/trajectories/${T1.id}/words`]}>
      <AuthProvider createClient={(() => makeClient() as unknown as AuthClient) satisfies CreateAuthClient}>
        <App />
        <UntilWordsMoves />
      </AuthProvider>
    </MemoryRouter>,
  );
}

const none = () => json({ translation: null }, 200);

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Trajectory translate button", () => {
  it("Scenario: Word without a translation shows Translate", async () => {
    const fetch = routedFetch({ get: none, post: () => json({ translation: TRANSLATION }, 200) });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "propulsion" }));
    expect(await screen.findByRole("button", { name: "Translate" })).toBeEnabled();
    expect(posts(fetch)).toHaveLength(0);
  });

  it("Scenario: Translation in progress disables the button", async () => {
    const fetch = routedFetch({ get: none, post: () => new Promise<Response>(() => undefined) });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "propulsion" }));
    await userEvent.click(await screen.findByRole("button", { name: "Translate" }));
    const busy = await screen.findByRole("button", { name: "Translating…" });
    expect(busy).toBeDisabled();
    await userEvent.click(busy);
    expect(posts(fetch)).toHaveLength(1);
    const input = posts(fetch)[0]?.[0];
    expect(input).toBe(`${API}/trajectories/${T1.id}/words/en%3Apropulsion/translation`);
  });

  it("Scenario: Finished translation replaces the button", async () => {
    const fetch = routedFetch({ get: none, post: () => json({ translation: TRANSLATION }, 200) });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "propulsion" }));
    await userEvent.click(await screen.findByRole("button", { name: "Translate" }));
    expect(await screen.findByText(/hajtómű, meghajtás/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Translate" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Translating…" })).not.toBeInTheDocument();
    expect(posts(fetch)).toHaveLength(1);
  });

  it("Scenario: Stored translation is shown on reopening", async () => {
    const fetch = routedFetch({ get: () => json({ translation: TRANSLATION }, 200), post: () => json({ translation: TRANSLATION }, 200) });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "propulsion" }));
    expect(await screen.findByText(/hajtómű, meghajtás/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Translate" })).not.toBeInTheDocument();
    // close and open again: still shown, no request
    const before = fetch.mock.calls.length;
    await userEvent.click(screen.getByRole("button", { name: "propulsion" }));
    await waitFor(() => {
      expect(screen.queryByText(/hajtómű, meghajtás/)).not.toBeInTheDocument();
    });
    await userEvent.click(screen.getByRole("button", { name: "propulsion" }));
    expect(await screen.findByText(/hajtómű, meghajtás/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Translate" })).not.toBeInTheDocument();
    expect(posts(fetch)).toHaveLength(0);
    expect(fetch.mock.calls.length).toBeGreaterThanOrEqual(before);
  });

  it("Scenario: Failed translation keeps the button", async () => {
    let n = 0;
    const fetch = routedFetch({
      get: none,
      post: () => {
        n += 1;
        return n === 1 ? json({ message: "The translation failed" }, 502) : Promise.reject(new TypeError("network"));
      },
    });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "propulsion" }));
    await userEvent.click(await screen.findByRole("button", { name: "Translate" }));
    expect(await screen.findByText("Translation failed. Try again.")).toBeInTheDocument();
    const again = screen.getByRole("button", { name: "Translate" });
    expect(again).toBeEnabled();
    await userEvent.click(again);
    await waitFor(() => {
      expect(posts(fetch)).toHaveLength(2);
    });
    expect(await screen.findByText("Translation failed. Try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Translate" })).toBeEnabled();
  });
});
