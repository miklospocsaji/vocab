import {
  CreatePracticeSetRequest,
  PRACTICE_MESSAGES,
  TRANSLATION_RUN_POLL_MS,
  WORDS_PAGE_SIZE,
  type PracticeSet,
  type TranslationRun,
} from "@vocab/contracts";
import { act, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";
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

const T1 = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "English reading",
  foreignLanguage: "en",
  ownLanguage: "hu",
  createdAt: "2026-01-01T10:00:00.000Z",
};

const RUN: TranslationRun = {
  id: "22222222-2222-4222-8222-222222222222",
  scope: "missing",
  book: null,
  total: 4,
  translated: 0,
  failed: 0,
  startedAt: 1_700_000_000_000,
  endedAt: null,
};

/** The book `b1` holds the first words of the trajectory. */
const BOOK_WORD_COUNT = 3;
const LIST_FAILURE = "The practice sets cannot be read now";

/** What the API holds; a test changes it to let a run go on. */
type Server = {
  /** The trajectory holds `word0` … `word<total - 1>`. */
  total: number;
  /** The numbers of the translated words. */
  translated: Set<number>;
  run: TranslationRun | null;
  sets: PracticeSet[];
  /** Whether reading the practice sets fails. */
  listFails: boolean;
  /** Answers to reading the practice sets wait for this. */
  listHeld?: Promise<void>;
};

/** A server whose first `translated` of `total` words have a translation. */
const holding = (total: number, translated: number): Server => ({
  total,
  translated: new Set(Array.from({ length: translated }, (_, n) => n)),
  run: null,
  sets: [],
  listFails: false,
});

const json = (body: unknown, status: number) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

const urlOf = (input: Parameters<typeof globalThis.fetch>[0]): string =>
  typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

const translationOf = (wordId: string) => ({
  wordId,
  lemma: "lemma",
  meanings: [{ partOfSpeech: "noun", translations: ["jelentes"], hint: null }],
  sentences: [{ lookupId: "l1", meaning: 1, translation: "mondat" }],
  createdAt: 1_700_000_000_000,
});

function wordsPage(server: Server, query: URLSearchParams) {
  const page = Number(query.get("page") ?? "1");
  const total = query.get("book") === "b1" ? Math.min(BOOK_WORD_COUNT, server.total) : server.total;
  const numbers = Array.from({ length: total }, (_, n) => n);
  return {
    words: numbers.slice((page - 1) * WORDS_PAGE_SIZE, page * WORDS_PAGE_SIZE).map((n) => ({
      id: `en:word${String(n)}`,
      word: `word${String(n)}`,
      stem: `word${String(n)}`,
      lookupCount: 1,
      lastLookedUpAt: Date.UTC(2021, 2, 2, 12, 0, 0),
      lastBookTitle: "Project Hail Mary",
      otherBookCount: 0,
      translated: server.translated.has(n),
    })),
    total,
    translatedCount: numbers.filter((n) => server.translated.has(n)).length,
    page,
  };
}

/** Serves what `server` holds at the time of each request; returns the bodies of the requests to create a set. */
function serve(server: Server): { creates: unknown[] } {
  const creates: unknown[] = [];

  const create = (body: unknown): Promise<Response> => {
    creates.push(body);
    const request = CreatePracticeSetRequest.safeParse(body);
    if (!request.success) return json({ message: request.error.issues[0]?.message }, 400);
    const { wordCount, name } = request.data;
    if (wordCount > server.translated.size) return json({ message: PRACTICE_MESSAGES.notEnoughWords }, 400);
    const set: PracticeSet = {
      id: "33333333-3333-4333-8333-333333333333",
      name: name ?? `${String(wordCount)} random words`,
      wordCount,
      createdAt: 1_700_000_000_000,
      unfinishedSessionId: null,
    };
    server.sets = [set, ...server.sets];
    return json(set, 201);
  };

  const answer = (url: URL, init: RequestInit | undefined): Promise<Response> => {
    const path = url.pathname;
    const method = init?.method ?? "GET";
    if (path.endsWith("/config.json")) return json(CONFIG, 200);
    if (path.endsWith("/me")) return json({ userId: "u", email: "a@b.co" }, 200);
    if (path === `/trajectories/${T1.id}/practice-sets`) {
      if (method === "POST") return create(JSON.parse(init?.body as string));
      if (server.listFails) return json({ message: LIST_FAILURE }, 500);
      const list = { sets: server.sets, translatedWordCount: server.translated.size };
      return (server.listHeld ?? Promise.resolve()).then(() => json(list, 200));
    }
    if (path.endsWith("/translation-run")) {
      if (method !== "POST") return json({ run: server.run }, 200);
      server.run = { ...RUN, total: server.total };
      return json({ run: server.run }, 201);
    }
    if (path.endsWith("/translation")) {
      const wordId = decodeURIComponent(path.split("/").at(-2) ?? "");
      const n = Number(wordId.replace("en:word", ""));
      if (method === "POST") server.translated.add(n);
      return json({ translation: server.translated.has(n) ? translationOf(wordId) : null }, 200);
    }
    if (path.endsWith("/lookups")) {
      return json({ lookups: [{ id: "l1", sentence: "A sentence.", bookTitle: "Project Hail Mary", lookedUpAt: null }] }, 200);
    }
    if (path.endsWith("/words")) return json(wordsPage(server, url.searchParams), 200);
    if (path === `/trajectories/${T1.id}`) {
      const books = server.total === 0 ? [] : [{ id: "b1", title: "Project Hail Mary", wordCount: BOOK_WORD_COUNT }];
      const detail = {
        trajectory: T1,
        bookCount: books.length,
        wordCount: server.total,
        lookupCount: server.total,
        books,
      };
      return json(detail, 200);
    }
    return json({ trajectories: [T1] }, 200);
  };
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>((input, init) => answer(new URL(urlOf(input), "http://localhost"), init)),
  );
  return { creates };
}

/** Shows the address the app is at, next to the app. */
function Address(): ReactNode {
  return <div data-testid="address">{useLocation().pathname}</div>;
}

/** Opens the trajectory's Practice page and waits for its name; returns what closes the page. */
async function openPage(): Promise<() => void> {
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
    <MemoryRouter initialEntries={[`/trajectories/${T1.id}`]}>
      <AuthProvider createClient={createClient}>
        <App />
      </AuthProvider>
      <Address />
    </MemoryRouter>,
  );
  await screen.findByRole("heading", { name: T1.name });
  return unmount;
}

const user = userEvent.setup({ delay: null });

const NOTHING_TO_CHOOSE = "Translate some words first.";
const NO_WORDS = "No words yet. Upload a Kindle vocab.db first.";
const NO_SETS = "No sets yet. Create one from random translated words.";
const SHORTCUTS = ["10", "20", "30"];
const button = (name: string): HTMLElement => screen.getByRole("button", { name });
/** Follows one of the trajectory's tabs, so without a page reload. */
const followTab = (name: "Practice" | "Words"): Promise<void> =>
  user.click(within(screen.getByRole("navigation", { name: "Trajectory" })).getByRole("link", { name }));
const numberField = (): HTMLInputElement =>
  screen.getByLabelText<HTMLInputElement>(/^Number of words/, { selector: "input" });
const nameField = (): HTMLElement => screen.getByRole("textbox", { name: /^Name/ });
const formControls = (): HTMLElement[] => [numberField(), nameField(), button("Create set")];

const expectFormDisabled = (): void => {
  for (const control of [...formControls(), ...SHORTCUTS.map(button)]) expect(control).toBeDisabled();
};
/** The shortcuts also depend on the number of translated words, so they are not checked here. */
const expectFormEnabled = (): void => {
  for (const control of formControls()) expect(control).toBeEnabled();
  expect(screen.queryByText(NOTHING_TO_CHOOSE)).not.toBeInTheDocument();
};
/** Gives something that should not happen the time to do so. */
const settle = (): Promise<unknown> => act(() => vi.advanceTimersByTimeAsync(50));

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
  // The clock also follows the real one, so that waiting for an element works as usual.
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// Every case of a scenario is inside its one test: each test here is named after a scenario.
describe("The form of the Practice section", () => {
  it("Scenario: Form is disabled without translated words", async () => {
    serve(holding(4, 0));
    const closeUntranslated = await openPage();
    // Both in the list, where a phone shows it first, and in the sheet with the disabled form.
    expect(await screen.findAllByText(NOTHING_TO_CHOOSE)).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "New set" }).closest(".sheet")).toHaveTextContent(NOTHING_TO_CHOOSE);
    expect(screen.queryByText(NO_SETS)).not.toBeInTheDocument();
    expect(screen.queryByText(NO_WORDS)).not.toBeInTheDocument();
    expectFormDisabled();
    closeUntranslated();

    // The form is there before the first upload too.
    serve(holding(0, 0));
    const closeEmpty = await openPage();
    expect(await screen.findByText(NOTHING_TO_CHOOSE)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Go to words" })).not.toBeInTheDocument();
    expectFormDisabled();
    closeEmpty();

    // While the number of translated words is not known, nothing can be entered either.
    serve({ ...holding(4, 4), listFails: true });
    await openPage();
    expect(await screen.findByText(LIST_FAILURE)).toBeInTheDocument();
    expect(screen.queryByText(NOTHING_TO_CHOOSE)).not.toBeInTheDocument();
    expect(screen.queryByText(NO_SETS)).not.toBeInTheDocument();
    expectFormDisabled();
  });

  it("Scenario: Go to words opens the Words page", async () => {
    serve(holding(4, 0));
    await openPage();
    const link = await screen.findByRole("link", { name: "Go to words" });
    expect(link).toHaveClass("btn", "main");
    await user.click(link);
    expect(await screen.findByRole("button", { name: "word0" })).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByTestId("address").textContent).toBe(`/trajectories/${T1.id}/words`);
    expect(screen.queryByRole("button", { name: "Create set" })).not.toBeInTheDocument();
  });

  it("Scenario: Form says how many words there are to choose from", async () => {
    serve(holding(500, 412));
    const close = await openPage();
    expect(await screen.findByText("Random words from your 412 translated words.")).toBeInTheDocument();
    expectFormEnabled();
    close();

    serve(holding(4, 1));
    await openPage();
    expect(await screen.findByText("Random words from your 1 translated word.")).toBeInTheDocument();
    expectFormEnabled();
  });

  it("Scenario: Number of words to choose from ignores the book filter", async () => {
    serve(holding(500, 412));
    await openPage();
    expect(await screen.findByText("Random words from your 412 translated words.")).toBeInTheDocument();

    await followTab("Words");
    await user.selectOptions(await screen.findByRole("combobox", { name: "Book" }), "b1");
    // Words now shows the words of the book, all of them translated.
    expect(await screen.findByText("3 of 3 words translated")).toBeInTheDocument();
    await followTab("Practice");
    expect(await screen.findByText("Random words from your 412 translated words.")).toBeInTheDocument();
    expectFormEnabled();
  });

  it("Scenario: Shortcut fills in the number of words", async () => {
    const { creates } = serve(holding(500, 412));
    await openPage();
    // Until the API has said how many words there are, the shortcuts are disabled.
    await screen.findByText(/\b412 translated words/);
    await user.click(button("20"));
    expect(numberField().value).toBe("20");
    await settle();
    expect(creates).toEqual([]);

    // Each one replaces what the field holds, and leaves the name alone.
    await user.type(nameField(), "Evening");
    for (const shortcut of ["10", "30", "20"]) {
      await user.click(button(shortcut));
      expect(numberField().value).toBe(shortcut);
    }
    await user.clear(nameField());
    await settle();
    expect(creates).toEqual([]);

    await user.click(button("Create set"));
    expect(await screen.findByText("20 random words")).toBeInTheDocument();
    expect(creates).toEqual([{ wordCount: 20 }]);
  });

  it("Scenario: Shortcut above the number of translated words is disabled", async () => {
    const cases = [
      { translated: 20, enabled: ["10", "20"] },
      { translated: 19, enabled: ["10"] },
      { translated: 9, enabled: [] },
      { translated: 30, enabled: SHORTCUTS },
    ];
    for (const { translated, enabled } of cases) {
      serve(holding(40, translated));
      const close = await openPage();
      await screen.findByText(new RegExp(`\\b${String(translated)} translated words`));
      const enabledNow = SHORTCUTS.filter((name) => !(button(name) as HTMLButtonElement).disabled);
      expect(enabledNow, `with ${String(translated)} translated words`).toEqual(enabled);
      expectFormEnabled();
      close();
    }
  });

  it("Scenario: Practice page without sets says so", async () => {
    let answerList = (): void => undefined;
    const listHeld = new Promise<void>((resolve) => {
      answerList = resolve;
    });
    serve({ ...holding(500, 412), listHeld });
    await openPage();
    await settle();
    // Until the API has answered, the page does not know whether there are sets.
    expect(screen.queryByText(NO_SETS)).not.toBeInTheDocument();
    expect(screen.queryByText(NOTHING_TO_CHOOSE)).not.toBeInTheDocument();
    answerList();

    expect(await screen.findByText(NO_SETS)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Practice sets" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "New set" }).closest(".sheet")).toContainElement(numberField());
    expectFormEnabled();
    for (const name of SHORTCUTS) expect(button(name)).toBeEnabled();
    expect(screen.queryByRole("link", { name: "Go to words" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Upload words" })).not.toBeInTheDocument();

    // With the first set, the message goes.
    await user.type(numberField(), "4");
    await user.click(button("Create set"));
    expect(await screen.findByText("4 random words")).toBeInTheDocument();
    expect(screen.queryByText(NO_SETS)).not.toBeInTheDocument();
  });

  it("Scenario: Form follows new translations without a reload", async () => {
    const server = holding(4, 0);
    serve(server);
    const close = await openPage();
    expect(await screen.findAllByText(NOTHING_TO_CHOOSE)).not.toEqual([]);
    expectFormDisabled();

    await followTab("Words");
    await user.click(await screen.findByRole("button", { name: "Translate missing" }));
    await user.click(await screen.findByRole("button", { name: "Start" }));
    await screen.findByText("Translating: 0 of 4, 0 failed");
    for (const n of [0, 1, 2, 3]) server.translated.add(n);
    server.run = { ...RUN, translated: 4, endedAt: 1_700_000_060_000 };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TRANSLATION_RUN_POLL_MS);
    });
    await screen.findByText("4 translated, 0 failed");
    await followTab("Practice");
    expect(await screen.findByText("Random words from your 4 translated words.")).toBeInTheDocument();
    expectFormEnabled();
    close();

    // The first translation of a single word, made in its open row, counts too.
    serve(holding(4, 0));
    await openPage();
    expect(await screen.findAllByText(NOTHING_TO_CHOOSE)).not.toEqual([]);
    await followTab("Words");
    await user.click(await screen.findByRole("button", { name: "word0" }));
    await user.click(await screen.findByRole("button", { name: "Translate" }));
    await screen.findByText("1. noun jelentes");
    await followTab("Practice");
    expect(await screen.findByText("Random words from your 1 translated word.")).toBeInTheDocument();
    expectFormEnabled();
  });

  it("Scenario: Too many words shows a message", async () => {
    const server = holding(4, 4);
    const { creates } = serve(server);
    await openPage();
    expect(await screen.findByText(/\b4 translated words/)).toBeInTheDocument();
    expect(screen.queryByText(PRACTICE_MESSAGES.notEnoughWords)).not.toBeInTheDocument();

    await user.type(numberField(), "5");
    await user.click(button("Create set"));
    expect(await screen.findByText(PRACTICE_MESSAGES.notEnoughWords)).toBeInTheDocument();
    // The empty name is left out, so the API would have named the set.
    expect(creates).toEqual([{ wordCount: 5 }]);
    expect(server.sets).toEqual([]);
    expect(screen.queryByText("5 random words")).not.toBeInTheDocument();
    // The user can correct the number.
    expectFormEnabled();
  });
});
