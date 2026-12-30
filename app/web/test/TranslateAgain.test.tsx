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

const DETAIL = {
  trajectory: T1,
  bookCount: 1,
  wordCount: 1,
  lookupCount: 2,
  books: [{ id: "b1", title: "Project Hail Mary", wordCount: 1 }],
};

const WORDS = {
  words: [
    {
      id: "en:propulsion",
      word: "propulsion",
      stem: "propulsion",
      lookupCount: 2,
      lastLookedUpAt: Date.UTC(2021, 2, 2, 12, 0, 0),
      lastBookTitle: "Project Hail Mary",
      otherBookCount: 0,
      translated: true,
    },
  ],
  total: 1,
  translatedCount: 1,
  page: 1,
};

const LOOKUPS = {
  lookups: [
    { id: "l2", sentence: "Second sentence.", bookTitle: "Project Hail Mary", lookedUpAt: Date.UTC(2021, 2, 2, 12, 0, 0) },
    { id: "l1", sentence: "First sentence.", bookTitle: "Project Hail Mary", lookedUpAt: Date.UTC(2021, 2, 1, 12, 0, 0) },
  ],
};

// The old translation knows only the first lookup; the new one, made after a later upload, both.
const OLD = {
  wordId: "en:propulsion",
  lemma: "oldlemma",
  meanings: [{ partOfSpeech: "noun", translations: ["oldword"], hint: null }],
  sentences: [{ lookupId: "l1", meaning: 1, translation: "oldmark" }],
  createdAt: 1_700_000_000_000,
};
const NEW = {
  wordId: "en:propulsion",
  lemma: "newlemma",
  meanings: [
    { partOfSpeech: "noun", translations: ["newword"], hint: null },
    { partOfSpeech: "noun", translations: ["newsecond"], hint: "newhint" },
  ],
  sentences: [
    { lookupId: "l2", meaning: 2, translation: "newmark2" },
    { lookupId: "l1", meaning: 1, translation: "newmark1" },
  ],
  createdAt: 1_700_000_100_000,
};

const json = (body: unknown, status: number) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

const urlOf = (input: Parameters<typeof globalThis.fetch>[0]): string =>
  typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

/** Serves a trajectory of one translated word; `post` answers its translation requests. */
function routedFetch(post: () => Promise<Response>) {
  const fetch = vi.fn<typeof globalThis.fetch>((input, init) => {
    const path = new URL(urlOf(input), "http://localhost").pathname;
    if (path.endsWith("/config.json")) return json(CONFIG, 200);
    if (path.endsWith("/me")) return json({ userId: "u", email: "a@b.co" }, 200);
    if (path.endsWith("/translation")) return init?.method === "POST" ? post() : json({ translation: OLD }, 200);
    if (path.endsWith("/lookups")) return json(LOOKUPS, 200);
    if (path.endsWith("/words")) return json(WORDS, 200);
    if (path === `/trajectories/${T1.id}`) return json(DETAIL, 200);
    if (path.endsWith("/translation-run")) return json({ run: null }, 200);
    return json({ trajectories: [T1] }, 200);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

/** The translation requests sent so far, with their parsed bodies. */
const posts = (fetch: ReturnType<typeof routedFetch>) =>
  fetch.mock.calls
    .filter(([input, init]) => urlOf(input).endsWith("/translation") && init?.method === "POST")
    .map(([input, init]) => ({
      url: urlOf(input),
      body: typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined,
    }));

const AGAIN_REQUEST = {
  url: `${API}/trajectories/${T1.id}/words/en%3Apropulsion/translation`,
  body: { again: true },
};

async function openWord(): Promise<void> {
  const createClient = (() =>
    ({
      getUser: vi.fn(() => Promise.resolve({ access_token: "tok-1", expired: false })),
      signinRedirect: vi.fn(() => Promise.resolve()),
      signinCallback: vi.fn(() => Promise.resolve(undefined)),
      signinSilent: vi.fn(() => Promise.resolve(null)),
      signoutRedirect: vi.fn(() => Promise.resolve()),
      removeUser: vi.fn(() => Promise.resolve()),
      events: { addSilentRenewError: vi.fn(() => () => undefined) },
    }) as unknown as AuthClient) satisfies CreateAuthClient;
  render(
    <MemoryRouter initialEntries={[`/trajectories/${T1.id}/words`]}>
      <AuthProvider createClient={createClient}>
        <App />
        <UntilWordsMoves />
      </AuthProvider>
    </MemoryRouter>,
  );
  await userEvent.click(await screen.findByRole("button", { name: "propulsion" }));
  await screen.findByText("First sentence.");
  await screen.findByText(/oldword/);
}

const sentenceRow = (sentence: string): string => screen.getByText(sentence).closest("li")?.textContent ?? "";

function expectOldTranslation(): void {
  expect(screen.getByText(/propulsion → oldlemma/)).toBeInTheDocument();
  expect(screen.getByText(/1\. noun oldword/)).toBeInTheDocument();
  expect(sentenceRow("First sentence.")).toContain("1. oldmark");
}

function expectNewTranslation(): void {
  expect(screen.getByText(/propulsion → newlemma/)).toBeInTheDocument();
  expect(screen.getByText(/1\. noun newword/)).toBeInTheDocument();
  expect(screen.getByText(/2\. noun newsecond \(newhint\)/)).toBeInTheDocument();
  expect(sentenceRow("First sentence.")).toContain("1. newmark1");
  expect(sentenceRow("Second sentence.")).toContain("2. newmark2");
  expect(screen.queryByText(/oldlemma|oldword|oldmark/)).not.toBeInTheDocument();
}

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Translate again button", () => {
  it("Scenario: Translated word shows Translate again", async () => {
    const fetch = routedFetch(() => json({ translation: NEW }, 200));
    await openWord();
    expect(await screen.findByRole("button", { name: "Translate again" })).toBeEnabled();
    expectOldTranslation();
    expect(screen.queryByRole("button", { name: "Translate" })).not.toBeInTheDocument();
    expect(posts(fetch)).toHaveLength(0);
  });

  it("Scenario: Old translation stays shown while translating again", async () => {
    const fetch = routedFetch(() => new Promise<Response>(() => undefined));
    await openWord();
    await userEvent.click(await screen.findByRole("button", { name: "Translate again" }));
    const busy = await screen.findByRole("button", { name: "Translating…" });
    expect(busy).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Translate again" })).not.toBeInTheDocument();
    expectOldTranslation();
    await waitFor(() => {
      expect(posts(fetch)).toEqual([AGAIN_REQUEST]);
    });
    await userEvent.click(busy);
    expect(posts(fetch)).toHaveLength(1);
    expectOldTranslation();
  });

  it("Scenario: New translation replaces the shown one", async () => {
    const fetch = routedFetch(() => json({ translation: NEW }, 200));
    await openWord();
    const heading = screen.getByRole("heading", { name: T1.name });
    await userEvent.click(await screen.findByRole("button", { name: "Translate again" }));
    await screen.findByText(/newword/);
    expectNewTranslation();
    expect(posts(fetch)).toEqual([AGAIN_REQUEST]);
    // the page was not loaded anew: its heading is still the same element
    expect(heading).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Translating…" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Translate again" })).toBeEnabled();
  });

  it("Scenario: Failed Translate again keeps the shown translation", async () => {
    // two errors from the API, then no answer at all, then a new translation
    const answers = [
      () => json({ message: "The translation failed" }, 502),
      () => json({ message: "The translation timed out" }, 504),
      () => Promise.reject<Response>(new TypeError("network")),
    ];
    let sent = 0;
    const fetch = routedFetch(() => {
      const answer = answers[sent];
      sent += 1;
      return answer === undefined ? json({ translation: NEW }, 200) : answer();
    });
    await openWord();
    for (let n = 1; n <= answers.length; n += 1) {
      await userEvent.click(await screen.findByRole("button", { name: "Translate again" }));
      await waitFor(() => {
        expect(posts(fetch)).toHaveLength(n);
      });
      expect(await screen.findByRole("button", { name: "Translate again" })).toBeEnabled();
      expect(screen.getByText("Translation failed. Try again.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Translate" })).not.toBeInTheDocument();
      expectOldTranslation();
    }
    await userEvent.click(screen.getByRole("button", { name: "Translate again" }));
    await screen.findByText(/newword/);
    expectNewTranslation();
    expect(screen.queryByText("Translation failed. Try again.")).not.toBeInTheDocument();
    expect(posts(fetch)).toEqual([AGAIN_REQUEST, AGAIN_REQUEST, AGAIN_REQUEST, AGAIN_REQUEST]);
  });
});
