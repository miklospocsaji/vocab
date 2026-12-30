import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { AuthProvider } from "../src/AuthProvider.tsx";
import type { AuthClient, CreateAuthClient } from "../src/auth.ts";
import { addTrajectoryStyles, removeTrajectoryStyles } from "./styles.ts";
import { resetViewport, setPhone } from "./viewport.ts";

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
const T1_PATH = `/trajectories/${T1.id}`;
const SESSION_ID = "33333333-3333-4333-8333-333333333333";
const SESSION_PATH = `${T1_PATH}/practice-sessions/${SESSION_ID}`;
const PRACTICE_PAGE = `${T1_PATH}/practice/${SESSION_ID}`;
const SET_ID = "22222222-2222-4222-8222-222222222222";
const NOW = Date.UTC(2026, 0, 2);

const DETAIL = {
  trajectory: T1,
  bookCount: 1,
  wordCount: 2,
  lookupCount: 2,
  books: [{ id: "b1", title: "Project Hail Mary", wordCount: 2 }],
};

const entry = (word: string) => ({
  id: `en:${word}`,
  word,
  stem: word,
  lookupCount: 1,
  lastLookedUpAt: NOW,
  lastBookTitle: "Project Hail Mary",
  otherBookCount: 0,
  translated: false,
});

const RESULT = { words: 2, answered: 0, right: 0, wrong: 0, dontKnow: 0, hints: 0 };
const SESSION = {
  id: SESSION_ID,
  setId: SET_ID,
  startedAt: NOW,
  endedAt: null,
  words: ["thimble", "gossamer"].map((word) => ({
    wordId: `en:${word}`,
    word,
    translation: { lemma: word, meanings: [{ partOfSpeech: "noun", translations: [`${word}-translated`], hint: null }] },
    sentence: `A sentence with ${word} in it.`,
    answer: null,
  })),
  result: RESULT,
};

const ANSWERS: Record<string, unknown> = {
  "GET /config.json": CONFIG,
  "GET /me": { userId: "u", email: "a@b.co" },
  "GET /health": { status: "ok", database: "ok", commit: "abc" },
  [`GET ${T1_PATH}`]: DETAIL,
  [`GET ${T1_PATH}/words`]: { words: [entry("propulsion"), entry("carapace")], total: 2, translatedCount: 0, page: 1 },
  [`GET ${T1_PATH}/words/en%3Apropulsion/lookups`]: {
    lookups: [{ id: "l1", sentence: "The propulsion failed.", bookTitle: "Project Hail Mary", lookedUpAt: NOW }],
  },
  [`GET ${T1_PATH}/words/en%3Apropulsion/translation`]: { translation: null },
  [`GET ${T1_PATH}/translation-run`]: { run: null },
  [`GET ${T1_PATH}/practice-sets`]: {
    translatedWordCount: 2,
    sets: [{ id: SET_ID, name: "Evening", wordCount: 2, createdAt: NOW, unfinishedSessionId: null }],
  },
  [`POST ${T1_PATH}/uploads`]: { booksAdded: 0, wordsAdded: 0, lookupsAdded: 0, lookupsSkipped: 0 },
  [`GET ${SESSION_PATH}`]: SESSION,
  [`POST ${SESSION_PATH}/answers`]: {
    answer: { wordId: "en:thimble", hintUsed: false, result: "dont-know", answerMs: 1_000, answeredAt: NOW + 1_000 },
    session: { endedAt: null, result: { ...RESULT, answered: 1, dontKnow: 1 } },
  },
  [`POST ${SESSION_PATH}/end`]: { endedAt: NOW + 60_000, result: RESULT },
};

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

/** Opens the app at `address` for a signed-in user on a phone; returns what closes it. */
function openApp(address: string): () => void {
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
  const { unmount } = render(
    <MemoryRouter initialEntries={[address]}>
      <AuthProvider createClient={createClient}>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  return unmount;
}

const button = (name: string | RegExp): HTMLElement => screen.getByRole("button", { name });

// This scenario is about heights and holds before and after the practice buttons get their new names, so
// both names count here. The tests of the practice page check the names themselves.
const KNOW = /^(I know|Got it)$/;
const DONT_KNOW = /^(I don't know|Don't know)$/;
const SHOW_SENTENCE = /^(Show the sentence|Hint)$/;

/** What the user would call a control, for the message of a failed check. */
const nameOf = (el: HTMLElement): string =>
  `${el.tagName.toLowerCase()} "${el.getAttribute("aria-label") ?? el.closest("label")?.textContent ?? el.textContent}"`;

/** The controls on screen that are lower than 44px. A minimum height has no effect on an inline element, as a link is by default. */
function lowControls(): string[] {
  return [...document.body.querySelectorAll<HTMLElement>("a, button, select, input, textarea, summary")]
    .filter((el) => {
      const { display, minHeight } = getComputedStyle(el);
      return display === "inline" || !(parseFloat(minHeight) >= 44);
    })
    .map(nameOf);
}

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
  setPhone();
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>((input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://localhost");
      const request = `${init?.method ?? "GET"} ${url.pathname}`;
      const answer = ANSWERS[request];
      return answer === undefined ? json({ message: `Unexpected request ${request}` }, 404) : json(answer);
    }),
  );
  addTrajectoryStyles();
});

afterEach(() => {
  removeTrajectoryStyles();
  resetViewport();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

// The test DOM has no layout: these tests check the computed styles that decide a control's height.
describe("Control heights on a phone", () => {
  it("Scenario: Trajectory page controls are 44px high on a phone", async () => {
    /** The links that every one of the three pages has: "All trajectories" and the tabs. */
    const expectSharedLinks = (): void => {
      expect(screen.getByRole("link", { name: "All trajectories" })).toBeInTheDocument();
      const tabs = within(screen.getByRole("navigation", { name: "Trajectory" })).getAllByRole("link");
      expect(tabs.map((tab) => tab.textContent)).toEqual(["Practice", "Words", "Upload"]);
    };
    // Every part that the scenario names is there, with its controls: first Practice with a set.
    const closePractice = openApp(T1_PATH);
    await screen.findByText("Evening");
    await userEvent.click(button("Delete"));
    for (const name of ["Create set", "10", "20", "30", "Practise", "Delete", "Yes, delete", "Cancel"]) {
      expect(button(name)).toBeInTheDocument();
    }
    expectSharedLinks();
    expect(lowControls()).toEqual([]);
    closePractice();

    // Then Words, with an opened word.
    const closeWords = openApp(`${T1_PATH}/words`);
    await userEvent.click(await screen.findByRole("button", { name: "propulsion" }));
    await screen.findByText("The propulsion failed.");
    expect(await screen.findByRole("button", { name: "Translate" })).toBeInTheDocument();
    for (const name of ["Translate all", "Next"]) expect(button(name)).toBeInTheDocument();
    expect(screen.getAllByRole("combobox")).toHaveLength(2);
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expectSharedLinks();
    expect(lowControls()).toEqual([]);
    closeWords();

    // Then Upload, with an upload's result.
    openApp(`${T1_PATH}/upload`);
    const field = await screen.findByLabelText("Kindle vocab.db");
    expect(field).toHaveAttribute("type", "file");
    await userEvent.upload(field, new File(["x"], "vocab.db"));
    await userEvent.click(button("Upload"));
    await screen.findByText("Nothing new in this file.");
    expect(screen.getByRole("link", { name: "See the words" })).toBeInTheDocument();
    expect(button("Upload")).toBeInTheDocument();
    expectSharedLinks();
    expect(lowControls()).toEqual([]);
  });

  it("Scenario: Practice controls are 44px high on a phone", async () => {
    // Before the answer, and with the meaning shown for a word the user says they know.
    const close = openApp(PRACTICE_PAGE);
    expect(await screen.findByRole("button", { name: KNOW })).toBeInTheDocument();
    for (const name of [SHOW_SENTENCE, DONT_KNOW, "End Practice"]) expect(button(name)).toBeInTheDocument();
    expect(lowControls()).toEqual([]);
    await userEvent.click(button(KNOW));
    expect(screen.getByText(/thimble-translated/)).toBeInTheDocument();
    for (const name of ["I was right", "I was wrong", "End Practice"]) expect(button(name)).toBeInTheDocument();
    expect(lowControls()).toEqual([]);
    close();

    // With the meaning shown for a word they do not know, and then the result.
    openApp(PRACTICE_PAGE);
    await userEvent.click(await screen.findByRole("button", { name: DONT_KNOW }));
    expect(screen.getByText(/thimble-translated/)).toBeInTheDocument();
    await waitFor(() => {
      expect(button("Next")).toBeEnabled();
    });
    expect(lowControls()).toEqual([]);
    await userEvent.click(button("End Practice"));
    expect(await screen.findByRole("link", { name: "Back to the trajectory" })).toBeInTheDocument();
    expect(lowControls()).toEqual([]);
  });
});
