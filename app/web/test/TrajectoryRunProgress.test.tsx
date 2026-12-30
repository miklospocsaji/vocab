import { TRANSLATION_RUN_POLL_MS, WORDS_PAGE_SIZE, type TranslationRun } from "@vocab/contracts";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { AuthProvider } from "../src/AuthProvider.tsx";
import type { AuthClient, CreateAuthClient } from "../src/auth.ts";
import { ProbeLinks } from "./words-address.tsx";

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

/** The book `b1` holds the first words of the trajectory, on one page. */
const BOOK_WORD_COUNT = 3;
/** Its title has a part that is wider than a phone and holds no space to break at. */
const LONG_TITLE = `Project Hail Mary ${"x".repeat(120)}`;

const RUN: TranslationRun = {
  id: "22222222-2222-4222-8222-222222222222",
  scope: "all",
  book: null,
  total: 640,
  translated: 118,
  failed: 2,
  startedAt: 1_700_000_000_000,
  endedAt: null,
};
const ENDED: TranslationRun = { ...RUN, translated: 638, failed: 2, endedAt: 1_700_000_900_000 };

/** What the API holds; a test changes it to let a run go on. */
type Server = {
  /** The trajectory holds `word0` … `word<total - 1>`. */
  total: number;
  /** The words from this number on have a translation. */
  translatedFrom: number;
  run: TranslationRun | null;
  /** Holds back the storing of a new run and the answer to its start, until it gives the run as it is then. */
  slowStart?: Promise<TranslationRun>;
};

const translationOf = (wordId: string) => ({
  wordId,
  lemma: "lemma",
  meanings: [{ partOfSpeech: "noun", translations: ["jelentes"], hint: null }],
  sentences: [{ lookupId: "l1", meaning: 1, translation: "mondat" }],
  createdAt: 1_700_000_000_000,
});

const json = (body: unknown, status: number) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

const urlOf = (input: Parameters<typeof globalThis.fetch>[0]): string =>
  typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

function wordsPage(server: Server, query: URLSearchParams) {
  const page = Number(query.get("page") ?? "1");
  const matching = Array.from({ length: query.get("book") === "b1" ? BOOK_WORD_COUNT : server.total }, (_, n) => ({
    id: `en:word${String(n)}`,
    word: `word${String(n)}`,
    stem: `word${String(n)}`,
    lookupCount: 1,
    lastLookedUpAt: Date.UTC(2021, 2, 2, 12, 0, 0),
    lastBookTitle: LONG_TITLE,
    otherBookCount: 0,
    translated: n >= server.translatedFrom,
  }));
  const sorted = query.get("sort") === "az" ? matching.toSorted((a, b) => (a.word < b.word ? -1 : 1)) : matching;
  return {
    words: sorted.slice((page - 1) * WORDS_PAGE_SIZE, page * WORDS_PAGE_SIZE),
    total: matching.length,
    translatedCount: matching.filter((w) => w.translated).length,
    page,
  };
}

/** Serves what `server` holds at the time of each request; returns when each request to read or start a run was sent. */
function serve(server: Server): { runReads: number[]; runStarts: number[] } {
  const runReads: number[] = [];
  const runStarts: number[] = [];
  const answer = (url: URL, method: string): Promise<Response> => {
    const path = url.pathname;
    if (path.endsWith("/config.json")) return json(CONFIG, 200);
    if (path.endsWith("/me")) return json({ userId: "u", email: "a@b.co" }, 200);
    if (path.endsWith("/translation-run")) {
      if (method === "POST") {
        runStarts.push(Date.now());
        if (server.slowStart !== undefined) {
          return server.slowStart.then((stored) => {
            server.run = stored;
            return json({ run: stored }, 201);
          });
        }
        server.run ={ ...RUN, total: server.total, translated: 0, failed: 0 };
        return json({ run: server.run }, 201);
      }
      runReads.push(Date.now());
      return json({ run: server.run }, 200);
    }
    if (path.endsWith("/uploads")) {
      server.total += 1;
      server.translatedFrom += 1;
      return json({ booksAdded: 0, wordsAdded: 1, lookupsAdded: 1, lookupsSkipped: 0 }, 200);
    }
    if (path.endsWith("/translation")) {
      const wordId = decodeURIComponent(path.split("/").at(-2) ?? "");
      const translated = method === "POST" || Number(wordId.replace("en:word", "")) >= server.translatedFrom;
      return json({ translation: translated ? translationOf(wordId) : null }, 200);
    }
    if (path.endsWith("/lookups")) {
      return json({ lookups: [{ id: "l1", sentence: "A sentence.", bookTitle: LONG_TITLE, lookedUpAt: null }] }, 200);
    }
    if (path.endsWith("/practice-sets")) {
      return json({ sets: [], translatedWordCount: server.total - server.translatedFrom }, 200);
    }
    if (path.endsWith("/words")) return json(wordsPage(server, url.searchParams), 200);
    if (path === `/trajectories/${T1.id}`) {
      const detail = {
        trajectory: T1,
        bookCount: 1,
        wordCount: server.total,
        lookupCount: server.total,
        books: [{ id: "b1", title: LONG_TITLE, wordCount: BOOK_WORD_COUNT }],
      };
      return json(detail, 200);
    }
    return json({ trajectories: [T1] }, 200);
  };
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>((input, init) => answer(new URL(urlOf(input), "http://localhost"), init?.method ?? "GET")),
  );
  return { runReads, runStarts };
}

/**
 * Opens the trajectory's Words page and waits for its table; returns what closes the page. `probes`
 * are shown beside the app.
 */
async function openPage(probes?: ReactNode): Promise<() => void> {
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
    <MemoryRouter initialEntries={[`/trajectories/${T1.id}/words`]}>
      <AuthProvider createClient={createClient}>
        <App />
        {probes}
      </AuthProvider>
    </MemoryRouter>,
  );
  await screen.findByRole("table");
  return unmount;
}

const user = userEvent.setup({ delay: null });

const ACTIONS = ["Translate missing", "Translate all", "Translate selected"];
const button = (name: string): HTMLElement => screen.getByRole("button", { name });
const checkbox = (word: string): HTMLElement => screen.getByRole("checkbox", { name: `Select ${word}` });
const rowOf = (word: string): HTMLElement => button(word).closest("tr") as HTMLTableRowElement;

/** Lets the page's clock run on, with everything that is due meanwhile. */
const pass = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const upload = async (): Promise<void> => {
  await user.upload(await screen.findByLabelText("Kindle vocab.db"), new File(["x"], "vocab.db"));
  await user.click(button("Upload"));
};

const followTab = (name: string): Promise<void> =>
  user.click(within(screen.getByRole("navigation", { name: "Trajectory" })).getByRole("link", { name }));

/** Leaves Words for Practice, as a user does. */
const openPractice = async (): Promise<void> => {
  await followTab("Practice");
  await screen.findByRole("button", { name: "Create set" });
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(screen.queryByText(/^Translating: /)).not.toBeInTheDocument();
};

const returnToWords = async (): Promise<void> => {
  await followTab("Words");
  await screen.findByRole("table");
};

const startTranslateAll = async (): Promise<void> => {
  await user.click(button("Translate all"));
  await user.click(await screen.findByRole("button", { name: "Start" }));
};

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

describe("Progress and result of a translation run", () => {
  it("Scenario: Progress is shown while a run runs", async () => {
    serve({ total: 640, translatedFrom: 522, run: RUN });
    const close = await openPage();
    expect(await screen.findByText("Translating: 120 of 640, 2 failed")).toBeInTheDocument();
    expect(screen.queryByText("118 translated, 2 failed")).not.toBeInTheDocument();
    close();

    // A run the user has just started is the latest one too: its progress takes the place of the last result.
    serve({ total: 640, translatedFrom: 2, run: ENDED });
    await openPage();
    await screen.findByText("638 translated, 2 failed");
    await user.click(button("Translate all"));
    await user.click(await screen.findByRole("button", { name: "Start" }));
    expect(await screen.findByText("Translating: 0 of 640, 0 failed")).toBeInTheDocument();
    expect(screen.queryByText("638 translated, 2 failed")).not.toBeInTheDocument();
  });

  it("Scenario: Progress updates without a reload", async () => {
    const server: Server = { total: 640, translatedFrom: 522, run: RUN };
    serve(server);
    await openPage();
    const heading = screen.getByRole("heading", { name: T1.name });
    await screen.findByText("Translating: 120 of 640, 2 failed");

    server.run = { ...RUN, translated: 200, failed: 2 };
    await pass(TRANSLATION_RUN_POLL_MS);
    expect(await screen.findByText("Translating: 202 of 640, 2 failed")).toBeInTheDocument();
    expect(screen.queryByText("Translating: 120 of 640, 2 failed")).not.toBeInTheDocument();
    // The page was not loaded anew: its heading is still the same element.
    expect(heading).toBeInTheDocument();
  });

  it("Scenario: Progress is requested at most every three seconds", async () => {
    const { runReads } = serve({ total: 640, translatedFrom: 522, run: RUN });
    await openPage();
    await screen.findByText("Translating: 120 of 640, 2 failed");

    // Browsing meanwhile loads the page's words again, but does not bring a request forward.
    await pass(1000);
    await user.click(button("Next"));
    await screen.findByText("Page 2 of 26");
    await pass(3000);
    await user.selectOptions(screen.getByRole("combobox", { name: "Book" }), "b1");
    await screen.findByText("0 of 3 words translated");
    await pass(5000);

    expect(screen.getByText("Translating: 120 of 640, 2 failed")).toBeInTheDocument();
    expect(runReads.length).toBeGreaterThanOrEqual(3);
    const gaps = runReads.slice(1).map((sentAt, i) => sentAt - (runReads[i] ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(3000);
  });

  /** After the return to Words: the progress is shown and goes on, and no action can start a second run. */
  const expectRunFollowed = async (server: Server, runStarts: readonly number[]): Promise<void> => {
    expect(await screen.findByText("Translating: 202 of 640, 2 failed")).toBeInTheDocument();
    // With a ticked word, only the run disables "Translate selected".
    await user.click(checkbox("word0"));
    expect(checkbox("word0")).toBeChecked();
    for (const name of ACTIONS) expect(button(name)).toBeDisabled();

    server.run = { ...RUN, translated: 300, failed: 2 };
    await pass(TRANSLATION_RUN_POLL_MS);
    expect(await screen.findByText("Translating: 302 of 640, 2 failed")).toBeInTheDocument();
    server.run = { ...RUN, translated: 400, failed: 2 };
    await pass(TRANSLATION_RUN_POLL_MS);
    expect(await screen.findByText("Translating: 402 of 640, 2 failed")).toBeInTheDocument();
    for (const name of ACTIONS) expect(button(name)).toBeDisabled();
    expect(runStarts).toHaveLength(1);
  };

  it("Scenario: Progress is right after coming back to Words", async () => {
    const server: Server = { total: 640, translatedFrom: 640, run: null };
    const { runStarts } = serve(server);
    await openPage();
    await startTranslateAll();
    await screen.findByText("Translating: 0 of 640, 0 failed");

    await openPractice();
    server.run = { ...RUN, translated: 200, failed: 2 };
    await returnToWords();
    await expectRunFollowed(server, runStarts);
  });

  it("Scenario: Progress is right after coming back to Words (start answered only after the return)", async () => {
    let answerStart: (stored: TranslationRun) => void = () => undefined;
    const slowStart = new Promise<TranslationRun>((resolve) => {
      answerStart = resolve;
    });
    const server: Server = { total: 640, translatedFrom: 640, run: null, slowStart };
    const { runStarts } = serve(server);
    await openPage();
    await startTranslateAll();
    await waitFor(() => {
      expect(runStarts).toHaveLength(1);
    });

    await openPractice();
    await returnToWords();
    // Until now the API knows of no run; whatever Words asks for on its return has been answered.
    await pass(100);
    expect(screen.queryByText(/^Translating: /)).not.toBeInTheDocument();

    answerStart({ ...RUN, translated: 200, failed: 2 });
    await expectRunFollowed(server, runStarts);
  });

  it("Scenario: Run that ended on another page shows its result", async () => {
    const server: Server = { total: 640, translatedFrom: 522, run: RUN };
    serve(server);
    await openPage();
    await screen.findByText("Translating: 120 of 640, 2 failed");
    expect(screen.getByText("118 of 640 words translated")).toBeInTheDocument();
    expect(within(rowOf("word2")).queryByLabelText("Translated")).not.toBeInTheDocument();

    await openPractice();
    server.run = ENDED;
    server.translatedFrom = 2;
    await returnToWords();
    expect(await screen.findByText("638 translated, 2 failed")).toBeInTheDocument();
    expect(screen.queryByText(/^Translating: /)).not.toBeInTheDocument();
    expect(await screen.findByText("638 of 640 words translated")).toBeInTheDocument();
    expect(within(rowOf("word2")).getByLabelText("Translated")).toBeInTheDocument();
    // One of the two failed words.
    expect(within(rowOf("word1")).queryByLabelText("Translated")).not.toBeInTheDocument();
    expect(button("Translate all")).toBeEnabled();
  });

  it("Scenario: Actions are disabled while a run runs",async () => {
    serve({ total: 30, translatedFrom: 28, run: { ...RUN, total: 30, translated: 2, failed: 1 } });
    await openPage(<ProbeLinks id={T1.id} />);
    await screen.findByText("Translating: 3 of 30, 1 failed");
    const expectActionsDisabled = (): void => {
      for (const name of ACTIONS) expect(button(name)).toBeDisabled();
    };
    // With a ticked word and words of both kinds, only the run disables the actions.
    await user.click(checkbox("word0"));
    expect(checkbox("word0")).toBeChecked();
    expectActionsDisabled();

    await user.click(button("Next"));
    await screen.findByText("Page 2 of 2");
    expect(button("word29")).toBeInTheDocument();
    expectActionsDisabled();

    await user.selectOptions(screen.getByRole("combobox", { name: "Sort" }), "A to Z");
    await screen.findByText("Page 1 of 2");
    // "word10" follows "word1" only in the alphabet.
    expect(rowOf("word1").nextElementSibling).toBe(rowOf("word10"));
    expectActionsDisabled();

    // The upload is on the Upload page.
    await user.click(screen.getByRole("link", { name: "probe-upload" }));
    await upload();
    await screen.findByText("Added 0 books, 1 words and 1 lookups.");
    await user.click(screen.getByRole("link", { name: "probe-words" }));
    await screen.findByText("2 of 31 words translated");
    await screen.findByText("Translating: 3 of 30, 1 failed");
    await user.click(checkbox("word0"));
    expect(checkbox("word0")).toBeChecked();
    expectActionsDisabled();

    await user.selectOptions(screen.getByRole("combobox", { name: "Book" }), "b1");
    await screen.findByText("0 of 3 words translated");
    expectActionsDisabled();

    await user.click(button("word1"));
    const translate = await screen.findByRole("button", { name: "Translate" });
    expect(translate).toBeEnabled();
    await user.click(translate);
    expect(await screen.findByText("1. noun jelentes")).toBeInTheDocument();
    expectActionsDisabled();
  });

  it("Scenario: Result is shown when the run ends", async () => {
    const server: Server = { total: 640, translatedFrom: 522, run: RUN };
    const { runReads } = serve(server);
    await openPage();
    const heading = screen.getByRole("heading", { name: T1.name });
    await screen.findByText("Translating: 120 of 640, 2 failed");
    expect(screen.getByText("118 of 640 words translated")).toBeInTheDocument();
    expect(within(rowOf("word2")).queryByLabelText("Translated")).not.toBeInTheDocument();

    server.run = ENDED;
    server.translatedFrom = 2;
    await pass(TRANSLATION_RUN_POLL_MS);
    expect(await screen.findByText("638 translated, 2 failed")).toBeInTheDocument();
    expect(screen.queryByText(/^Translating: /)).not.toBeInTheDocument();

    expect(await screen.findByText("638 of 640 words translated")).toBeInTheDocument();
    expect(within(rowOf("word2")).getByLabelText("Translated")).toBeInTheDocument();
    // One of the two failed words.
    expect(within(rowOf("word1")).queryByLabelText("Translated")).not.toBeInTheDocument();
    expect(heading).toBeInTheDocument();

    if (!(checkbox("word1") as HTMLInputElement).checked) await user.click(checkbox("word1"));
    for (const name of ACTIONS) expect(button(name)).toBeEnabled();

    // An ended run does not change any more, so the page stops asking for it.
    const reads = runReads.length;
    await pass(3 * TRANSLATION_RUN_POLL_MS);
    expect(runReads).toHaveLength(reads);
    expect(screen.getByText("638 translated, 2 failed")).toBeInTheDocument();
  });

  it("Scenario: Result is shown after a reload", async () => {
    serve({ total: 640, translatedFrom: 2, run: ENDED });
    const close = await openPage();
    expect(await screen.findByText("638 translated, 2 failed")).toBeInTheDocument();
    close();
    await openPage();
    expect(await screen.findByText("638 translated, 2 failed")).toBeInTheDocument();
    expect(screen.queryByText(/^Translating: /)).not.toBeInTheDocument();
  });

  it("Scenario: Run controls fit a phone", async () => {
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 844);
    const tap = (target: HTMLElement): Promise<unknown> => user.pointer({ keys: "[TouchA]", target });
    // The test DOM has no layout, so this checks the styles that decide the widths and the tap targets.
    const expectFitsPhone = (): void => {
      for (const el of document.body.querySelectorAll<HTMLElement>("*")) {
        for (const width of [el.style.width, el.style.minWidth]) {
          if (width.endsWith("px")) expect(parseFloat(width)).toBeLessThanOrEqual(390);
        }
        expect(Number(el.getAttribute("width") ?? "0")).toBeLessThanOrEqual(390);
        expect(el.style.whiteSpace).not.toBe("nowrap");
        if (el.style.display === "flex") expect(el.style.flexWrap).toBe("wrap");
      }
      for (const el of screen.getAllByText(new RegExp(LONG_TITLE))) expect(el.style.overflowWrap).toBe("anywhere");
      // The header above `main` has its own test, "Header fits a phone".
      const page = within(screen.getByRole("main"));
      for (const control of [...page.getAllByRole("button"), ...page.getAllByRole("checkbox")]) {
        expect(control).toBeVisible();
        expect(parseFloat(control.style.minHeight)).toBeGreaterThanOrEqual(44);
      }
    };

    const server: Server = { total: 4, translatedFrom: 3, run: null };
    serve(server);
    await openPage();
    await tap(checkbox("word0"));
    expect(checkbox("word0")).toBeChecked();
    await tap(button("word3"));
    await screen.findByRole("button", { name: "Translate again" });
    await tap(button("Translate all"));
    await screen.findByText("Words to translate: 4. Translations to replace: 1.");
    for (const name of [...ACTIONS, "Start", "Cancel", "Translate again"]) expect(button(name)).toBeEnabled();
    expectFitsPhone();

    // Starting the run closes its confirmation and shows the progress, with the word still open.
    await tap(button("Start"));
    await screen.findByText("Translating: 0 of 4, 0 failed");
    await waitFor(() => {
      expect(button("Translate again")).toBeEnabled();
    });
    expectFitsPhone();

    server.run = { ...ENDED, total: 4, translated: 3, failed: 1 };
    await pass(TRANSLATION_RUN_POLL_MS);
    await screen.findByText("3 translated, 1 failed");
    expectFitsPhone();
  });
});
