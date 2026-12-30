import { WORDS_PAGE_SIZE } from "@vocab/contracts";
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

/** The trajectory holds `word0` … `word29`, two pages; the book `b1` holds the first five of them, one page. */
const WORD_COUNT = 30;
const BOOK_WORD_COUNT = 5;
const BOOK_OPTION = `Project Hail Mary (${String(BOOK_WORD_COUNT)} words)`;

const DETAIL = {
  trajectory: T1,
  bookCount: 2,
  wordCount: WORD_COUNT,
  lookupCount: WORD_COUNT,
  books: [
    { id: "b1", title: "Project Hail Mary", wordCount: BOOK_WORD_COUNT },
    { id: "b2", title: "Another Book", wordCount: WORD_COUNT - BOOK_WORD_COUNT },
  ],
};

/** A page of words as the API answers it. "A to Z" puts `word27` on page 1 and `word7` on page 2, the default sort the reverse. */
function wordsPage(query: URLSearchParams, translated: readonly number[]) {
  const page = Number(query.get("page") ?? "1");
  const matching = Array.from({ length: query.get("book") === "b1" ? BOOK_WORD_COUNT : WORD_COUNT }, (_, n) => ({
    id: `en:word${String(n)}`,
    word: `word${String(n)}`,
    stem: `word${String(n)}`,
    lookupCount: 1,
    lastLookedUpAt: Date.UTC(2021, 2, 2, 12, 0, 0),
    lastBookTitle: "Project Hail Mary",
    otherBookCount: 0,
    translated: translated.includes(n),
  }));
  const sorted = query.get("sort") === "az" ? matching.toSorted((a, b) => (a.word < b.word ? -1 : 1)) : matching;
  return {
    words: sorted.slice((page - 1) * WORDS_PAGE_SIZE, page * WORDS_PAGE_SIZE),
    total: matching.length,
    translatedCount: matching.filter((w) => w.translated).length,
    page,
  };
}

const STARTED = {
  id: "22222222-2222-4222-8222-222222222222",
  scope: "selected",
  book: null,
  total: 3,
  translated: 0,
  failed: 0,
  startedAt: 1_700_000_000_000,
  endedAt: null,
};

const json = (body: unknown, status: number) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

const urlOf = (input: Parameters<typeof globalThis.fetch>[0]): string =>
  typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

/** Serves a trajectory that never had a run, in which the words with the numbers `translated` have a translation. */
function routedFetch(translated: readonly number[]) {
  let started = false;
  const fetch = vi.fn<typeof globalThis.fetch>((input, init) => {
    const url = new URL(urlOf(input), "http://localhost");
    const path = url.pathname;
    if (path.endsWith("/config.json")) return json(CONFIG, 200);
    if (path.endsWith("/me")) return json({ userId: "u", email: "a@b.co" }, 200);
    if (path.endsWith("/translation-run")) {
      if (init?.method !== "POST") return json({ run: started ? STARTED : null }, 200);
      started = true;
      return json({ run: STARTED }, 201);
    }
    if (path.endsWith("/words")) return json(wordsPage(url.searchParams, translated), 200);
    if (path === `/trajectories/${T1.id}`) return json(DETAIL, 200);
    return json({ trajectories: [T1] }, 200);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

/** The parsed bodies of the requests to start a run sent so far, with the word ids in a fixed order. */
const starts = (fetch: ReturnType<typeof routedFetch>) =>
  fetch.mock.calls
    .filter(([input, init]) => urlOf(input).endsWith("/translation-run") && init?.method === "POST")
    .map(([, init]) => {
      const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as { wordIds?: string[] };
      return { ...body, wordIds: body.wordIds?.toSorted() };
    });

/** Opens the trajectory's Words page and waits for its table. */
async function openPage(search = ""): Promise<void> {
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
    <MemoryRouter initialEntries={[`/trajectories/${T1.id}/words${search}`]}>
      <AuthProvider createClient={createClient}>
        <App />
        <UntilWordsMoves />
      </AuthProvider>
    </MemoryRouter>,
  );
  await screen.findByRole("table");
}

const button = (name: string): HTMLElement => screen.getByRole("button", { name });
const checkbox = (word: string): HTMLElement => screen.getByRole("checkbox", { name: `Select ${word}` });
/** How many of the shown rows are ticked. */
const tickedRows = (): number => screen.getAllByRole("checkbox", { name: /^Select / }).filter((c) => (c as HTMLInputElement).checked).length;

/** Presses the button with exactly this name, once it can be pressed. */
async function press(name: string): Promise<void> {
  await waitFor(() => {
    expect(button(name)).toBeEnabled();
  });
  await userEvent.click(button(name));
}

const choose = (list: "Book" | "Sort", option: string): Promise<void> =>
  userEvent.selectOptions(screen.getByRole("combobox", { name: list }), option);

/** Long enough for a request that is wrongly sent, or sent twice, to show up. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Selecting words to translate", () => {
  it("Scenario: Translate selected confirms the ticked words", async () => {
    const fetch = routedFetch([1, 4]);
    // A chosen book does not go into the request: the ticked words alone say what is translated.
    await openPage("?book=b1");
    for (const word of ["word0", "word1", "word3", "word4"]) await userEvent.click(checkbox(word));
    // A word unticked again is not selected.
    await userEvent.click(checkbox("word4"));
    expect(tickedRows()).toBe(3);

    await press("Translate selected");
    expect(await screen.findByText("Words to translate: 3. Translations to replace: 1.")).toBeInTheDocument();
    await settle();
    expect(starts(fetch)).toEqual([]);

    await press("Start");
    await waitFor(() => {
      expect(starts(fetch)).toEqual([{ scope: "selected", wordIds: ["en:word0", "en:word1", "en:word3"] }]);
    });
    await settle();
    expect(starts(fetch)).toHaveLength(1);
  });

  it("Scenario: Selection survives paging and sorting", async () => {
    routedFetch([7]);
    await openPage();
    await userEvent.click(checkbox("word7"));
    await press("Next");
    await screen.findByText("Page 2 of 2");
    expect(tickedRows()).toBe(0);
    await userEvent.click(checkbox("word27"));

    // The new sort starts at page 1, which now holds the second word; the first one is on page 2.
    await choose("Sort", "A to Z");
    await screen.findByText("Page 1 of 2");
    expect(checkbox("word27")).toBeChecked();
    expect(tickedRows()).toBe(1);
    await press("Next");
    await screen.findByText("Page 2 of 2");
    expect(checkbox("word7")).toBeChecked();
    expect(tickedRows()).toBe(1);

    await press("Translate selected");
    expect(await screen.findByText("Words to translate: 2. Translations to replace: 1.")).toBeInTheDocument();
  });

  it("Scenario: Changing the book clears the selection", async () => {
    routedFetch([]);
    await openPage();
    // Both words are also in the book chosen next, so a tick that was kept would show.
    await userEvent.click(checkbox("word0"));
    await userEvent.click(checkbox("word1"));
    expect(button("Translate selected")).toBeEnabled();

    await choose("Book", BOOK_OPTION);
    await screen.findByText("Page 1 of 1");
    expect(checkbox("word0")).not.toBeChecked();
    expect(checkbox("word1")).not.toBeChecked();
    expect(tickedRows()).toBe(0);
    expect(button("Translate all")).toBeEnabled();
    expect(button("Translate selected")).toBeDisabled();
  });

  it("Scenario: Actions without words are disabled", async () => {
    // Every word of the book is translated, but not every word of the trajectory.
    routedFetch([0, 1, 2, 3, 4]);
    await openPage();
    expect(button("Translate missing")).toBeEnabled();
    await choose("Book", BOOK_OPTION);
    await screen.findByText("Page 1 of 1");
    expect(button("Translate missing")).toBeDisabled();
    expect(button("Translate selected")).toBeDisabled();
    expect(button("Translate all")).toBeEnabled();

    // The missing tick is what disables it: a ticked word enables it, and unticking disables it again.
    await userEvent.click(checkbox("word2"));
    expect(button("Translate selected")).toBeEnabled();
    await userEvent.click(checkbox("word2"));
    expect(button("Translate selected")).toBeDisabled();
  });
});
