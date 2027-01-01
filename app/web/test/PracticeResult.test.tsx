import {
  AnswerPracticeWordRequest,
  AnswerPracticeWordResponse,
  PracticeSession,
  PracticeSessionState,
  PracticeSetListResponse,
  TrajectoryDetailResponse,
  WordLookupsResponse,
  type PracticeAnswerResult,
  type PracticeSessionWord,
} from "@vocab/contracts";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";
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
const TRAJECTORY_ID = "11111111-1111-4111-8111-111111111111";
const SET_ID = "22222222-2222-4222-8222-222222222222";
const SESSION_ID = "33333333-3333-4333-8333-333333333333";
const TRAJECTORY_PATH = `/trajectories/${TRAJECTORY_ID}`;
const SESSION_PATH = `${TRAJECTORY_PATH}/practice-sessions/${SESSION_ID}`;
const READ_TRAJECTORY = `GET ${TRAJECTORY_PATH}`;
const READ_SETS = `GET ${TRAJECTORY_PATH}/practice-sets`;
const READ = `GET ${SESSION_PATH}`;
const ANSWER = `POST ${SESSION_PATH}/answers`;
const END = `POST ${SESSION_PATH}/end`;
const STARTED_AT = Date.UTC(2026, 0, 2);
const ENDED_AT = STARTED_AT + 60_000;

const SAVING_FAILED = "Saving failed. Try again.";
/** The API may take 30 seconds; the page gives up on the end after 35. */
const API_LIMIT_MS = 30_000;
const PAGE_LIMIT_MS = 35_000;

type Word = PracticeSessionWord;

/** An unanswered word with a sentence, whose meaning is "<word>-translated". */
const practiceWord = (word: string): Word => ({
  wordId: `en:${word}`,
  word,
  translation: { lemma: word, meanings: [{ partOfSpeech: "noun", translations: [`${word}-translated`], hint: null }] },
  sentence: `A sentence with ${word} in it.`,
  answer: null,
});

const answered = (word: Word, result: PracticeAnswerResult, hintUsed: boolean): Word => ({
  ...word,
  answer: { wordId: word.wordId, hintUsed, result, answerMs: 1_000, answeredAt: STARTED_AT + 1_000 },
});

const [THIMBLE, GOSSAMER, ABHORS, BRISK] = [
  practiceWord("thimble"),
  practiceWord("gossamer"),
  practiceWord("abhors"),
  practiceWord("brisk"),
] as const;
const FOUR_WORDS: Word[] = [THIMBLE, GOSSAMER, ABHORS, BRISK];

/** What the API does with a request: do it, answer an error, break the connection, or never answer. */
type Reply = "ok" | "error" | "offline" | "silent";

type Server = {
  words: Word[];
  endedAt: number | null;
  /** What happens to the next answers, in order; every later answer is stored. */
  answerReplies: Reply[];
  /** What happens to the next requests to end the session, in order; every later one ends it. */
  endReplies: Reply[];
  /** Every request to a practice route, as "<method> <path>". */
  requests: string[];
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const resultOf = (words: readonly Word[]): PracticeSession["result"] => {
  const answers = words.flatMap((w) => (w.answer === null ? [] : [w.answer]));
  const count = (result: PracticeAnswerResult): number => answers.filter((a) => a.result === result).length;
  return {
    words: words.length,
    answered: answers.length,
    right: count("right"),
    wrong: count("wrong"),
    dontKnow: count("dont-know"),
    hints: answers.filter((a) => a.hintUsed).length,
  };
};

/** The trajectory of the session, and its one set. */
const DETAIL = TrajectoryDetailResponse.parse({
  trajectory: {
    id: TRAJECTORY_ID,
    name: "English reading",
    foreignLanguage: "en",
    ownLanguage: "hu",
    createdAt: "2026-01-01T10:00:00.000Z",
  },
  bookCount: 1,
  wordCount: 4,
  lookupCount: 4,
  books: [{ id: "b1", title: "Project Hail Mary", wordCount: 4 }],
});
const SETS = PracticeSetListResponse.parse({
  sets: [{ id: SET_ID, name: "Evening", wordCount: 4, createdAt: STARTED_AT, unfinishedSessionId: null }],
  translatedWordCount: 4,
});

/** A title without a space to break at. */
const LONG_TITLE = "b".repeat(60);
/** The lookups of every word: in two books. */
const LOOKUPS = WordLookupsResponse.parse({
  lookups: [LONG_TITLE, "Project Hail Mary"].map((bookTitle, i) => ({
    id: `l${String(i)}`,
    sentence: null,
    bookTitle,
    lookedUpAt: STARTED_AT - i * 60_000,
  })),
});

/** The API with one session of `words`. */
function serve(words: Word[], start: Partial<Pick<Server, "endedAt" | "answerReplies" | "endReplies">> = {}): Server {
  const server: Server = { words, endedAt: null, answerReplies: [], endReplies: [], requests: [], ...start };

  const store = (request: AnswerPracticeWordRequest): Response => {
    const known = server.words.find((w) => w.wordId === request.wordId);
    if (known === undefined) return json({ message: "The word is not in this practice session" }, 400);
    if (known.answer === null && server.endedAt !== null) return json({ message: "This practice session has ended" }, 409);
    const answer = known.answer ?? { ...request, answeredAt: ENDED_AT };
    server.words = server.words.map((w) => (w === known ? { ...w, answer } : w));
    if (server.words.every((w) => w.answer !== null)) server.endedAt ??= ENDED_AT;
    const session = { endedAt: server.endedAt, result: resultOf(server.words) };
    return json(AnswerPracticeWordResponse.parse({ answer, session }));
  };

  const end = (): Response => {
    server.endedAt ??= ENDED_AT;
    return json(PracticeSessionState.parse({ endedAt: server.endedAt, result: resultOf(server.words) }));
  };

  const respond = (reply: Reply, ok: () => Response, signal: AbortSignal | null | undefined): Promise<Response> => {
    switch (reply) {
      case "ok":
        return Promise.resolve(ok());
      case "error":
        return Promise.resolve(json({ message: "The database is away" }, 500));
      case "offline":
        return Promise.reject(new TypeError("Failed to fetch"));
      case "silent":
        // As a real fetch: it stays open until the page aborts it.
        return new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
    }
  };

  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>((input, init) => {
      const path = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://localhost")
        .pathname;
      const request = `${init?.method ?? "GET"} ${path}`;
      if (path.endsWith("/config.json")) return Promise.resolve(json(CONFIG));
      if (path.endsWith("/me")) return Promise.resolve(json({ userId: "u", email: "a@b.co" }));
      if (path.includes("/practice-")) server.requests.push(request);
      if (request === READ_TRAJECTORY) return Promise.resolve(json(DETAIL));
      if (request === READ_SETS) return Promise.resolve(json(SETS));
      if (path.endsWith("/lookups")) return Promise.resolve(json(LOOKUPS));
      if (request === READ) {
        return Promise.resolve(
          json(
            PracticeSession.parse({
              id: SESSION_ID,
              setId: SET_ID,
              startedAt: STARTED_AT,
              endedAt: server.endedAt,
              words: server.words,
              result: resultOf(server.words),
            }),
          ),
        );
      }
      if (request === ANSWER) {
        const body = AnswerPracticeWordRequest.parse(JSON.parse(typeof init?.body === "string" ? init.body : "null"));
        return respond(server.answerReplies.shift() ?? "ok", () => store(body), init?.signal);
      }
      if (request === END) return respond(server.endReplies.shift() ?? "ok", end, init?.signal);
      return Promise.resolve(json({ message: `Unexpected request ${request}` }, 500));
    }),
  );
  return server;
}

/** Lets the page's clock run on by `ms`, with everything that is due meanwhile. */
const pass = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

/** Lets requests and renders finish until `check` holds, without moving the page's clock. */
async function until(check: () => void): Promise<void> {
  for (let round = 0; round < 50; round += 1) {
    try {
      check();
      return;
    } catch {
      await pass(0);
    }
  }
  check();
}

/** Lets everything finish that needs no time, before a check that something did not happen. */
const settle = async (): Promise<void> => {
  for (let round = 0; round < 10; round += 1) await pass(0);
};

/** Holds the address the app is at, next to the app; as an attribute, since the checks here read all the text. */
function Address(): ReactNode {
  const { pathname, search } = useLocation();
  return <span data-testid="address" data-address={pathname + search} />;
}

/** Opens the session's page; returns what closes it. */
function openPage(): () => void {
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
    <MemoryRouter initialEntries={[`/trajectories/${TRAJECTORY_ID}/practice/${SESSION_ID}`]}>
      <AuthProvider createClient={createClient}>
        <App />
      </AuthProvider>
      <Address />
    </MemoryRouter>,
  );
  return unmount;
}

const button = (name: string): HTMLElement => screen.getByRole("button", { name });

/** Presses a button that is on screen; as in a browser, pressing a disabled one does nothing. */
const press = (name: string): void => {
  fireEvent.click(button(name));
};

/** Waits for an unanswered word of the session. */
const expectWord = (word: string, progress: string): Promise<void> =>
  until(() => {
    expect(screen.getByRole("heading", { name: word })).toBeInTheDocument();
    expect(screen.getByText(progress)).toBeInTheDocument();
    expect(button("I know")).toBeInTheDocument();
  });

const expectFailure = (): Promise<void> =>
  until(() => {
    expect(screen.getByRole("alert")).toHaveTextContent(SAVING_FAILED);
  });

/** Waits for the result, which is all the page shows then, with the link back to the trajectory. */
async function expectResult(result: string): Promise<void> {
  await until(() => {
    expect(screen.getByText(result)).toBeInTheDocument();
  });
  const links = screen.getAllByRole("link");
  expect(links.map((link) => link.getAttribute("href"))).toEqual([`/trajectories/${TRAJECTORY_ID}`]);
  expect(screen.queryAllByRole("button")).toEqual([]);
  expect(screen.queryByText(/^\d+ of \d+$/)).not.toBeInTheDocument();
  for (const { word } of FOUR_WORDS) expect(document.body.textContent).not.toContain(word);
  expect(document.body.textContent).not.toContain(SAVING_FAILED);
}

/** The result's sentence, bar and counts for these words of a session. */
type Expected = {
  heading: "Set finished" | "Practice ended";
  sentence: string;
  /** The right, wrong and don't know parts of the bar, in percent of the whole bar. */
  bar: [right: number, wrong: number, dontKnow: number];
  counts: Record<string, number>;
};

/** Every part of the bar, in its order, as its width in percent. A part without an answer may be left out or be 0 wide. */
function barParts(): { el: HTMLElement; width: number }[] {
  const bars = [...screen.getByRole("main").querySelectorAll<HTMLElement>(".bar")];
  expect(bars).toHaveLength(1);
  // The sentence says the same, so a screen reader leaves the bar out.
  expect(bars[0]).toHaveAttribute("aria-hidden", "true");
  return [...(bars[0]?.children ?? [])].map((el) => {
    const { width } = (el as HTMLElement).style;
    expect(width).toMatch(/^[\d.]+%$/);
    return { el: el as HTMLElement, width: parseFloat(width) };
  });
}

/** The large count with this name: the element of the number, which stands beside the name. */
function countOf(name: string): HTMLElement {
  const label = within(screen.getByRole("main")).getByText(name);
  let group: HTMLElement | null = label;
  while (group !== null && !/\d/.test(group.textContent)) group = group.parentElement;
  const number = [...(group?.querySelectorAll<HTMLElement>("*") ?? [])].find((el) => /^\d+$/.test(el.textContent.trim()));
  if (group === null || number === undefined) throw new Error(`No number beside "${name}"`);
  // Nothing else is with them, so the number is this name's and not a neighbour's.
  expect(group.textContent.replace(name, "").trim()).toBe(number.textContent.trim());
  return number;
}

/** Waits for the result and checks all it shows. */
async function expectWholeResult({ heading, sentence, bar, counts }: Expected): Promise<void> {
  await expectResult(sentence);
  expect(screen.getAllByRole("heading").map((el) => el.textContent)).toEqual([heading]);
  expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  const widths = barParts().map((part) => part.width).filter((width) => width > 0);
  const expected = bar.filter((width) => width > 0);
  expect(widths).toHaveLength(expected.length);
  expected.forEach((width, i) => {
    expect(widths[i]).toBeCloseTo(width, 1);
  });
  for (const [name, count] of Object.entries(counts)) {
    expect(countOf(name).textContent.trim(), name).toBe(String(count));
  }
}

const wrapsAnywhere = (el: Element | null): boolean =>
  el !== null && (getComputedStyle(el).overflowWrap === "anywhere" || wrapsAnywhere(el.parentElement));

/** The test DOM has no layout, so this checks the styles that decide the widths and the tap targets. */
function expectFitsPhone(): void {
  for (const el of document.body.querySelectorAll<HTMLElement>("*")) {
    const style = getComputedStyle(el);
    for (const width of [style.width, style.minWidth]) {
      if (width.endsWith("px")) expect(parseFloat(width)).toBeLessThanOrEqual(390);
    }
    expect(Number(el.getAttribute("width") ?? "0")).toBeLessThanOrEqual(390);
    // Buttons side by side in a flex row wrap, so they never push each other off the screen.
    const isRow = style.display === "flex" && !style.flexDirection.startsWith("column");
    if (isRow && el.querySelectorAll(":scope > button").length > 1) expect(style.flexWrap).toBe("wrap");
    // Text without a space to break at wraps anywhere; the style is inherited.
    const ownText = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join("");
    if (ownText.length >= 30) expect(style.whiteSpace).not.toMatch(/^(nowrap|pre)$/);
    if (/\S{30}/.test(ownText)) expect(wrapsAnywhere(el), `"${ownText.slice(0, 40)}…" wraps`).toBe(true);
  }
  for (const control of [...screen.queryAllByRole("button"), ...screen.queryAllByRole("link")]) {
    expect(control).toBeVisible();
    const { display, minHeight } = getComputedStyle(control);
    expect(parseFloat(minHeight), control.textContent).toBeGreaterThanOrEqual(44);
    // A minimum height has no effect on an inline element, which a link is by default.
    expect(display, control.textContent).not.toBe("inline");
  }
}

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
  vi.useFakeTimers();
});
afterEach(() => {
  removeTrajectoryStyles();
  resetViewport();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// Every case of a scenario is inside its one test: each test here is named after a scenario.
describe("Result on the practice page", () => {
  it("Scenario: Last word shows the result", async () => {
    const answerFirstTwo = async (): Promise<void> => {
      await expectWord("thimble", "1 of 4");
      press("I know");
      press("I was right");
      await expectWord("gossamer", "2 of 4");
      press("Show the sentence");
      press("I know");
      press("I was right");
      await expectWord("abhors", "3 of 4");
    };
    const result = "4 of 4 words: 2 right, 1 wrong, 1 don't know, 1 hint";

    // The last word is judged: the result follows once the answer is stored.
    const judgedLast = serve(FOUR_WORDS);
    const close = openPage();
    await answerFirstTwo();
    press("I don't know");
    await until(() => {
      expect(button("Next")).toBeEnabled();
    });
    press("Next");
    await expectWord("brisk", "4 of 4");
    press("I know");
    press("I was wrong");
    await expectResult(result);
    expect(judgedLast.requests).toEqual([READ, ANSWER, ANSWER, ANSWER, ANSWER]);
    close();

    // The last word is not known: the session has ended, but the meaning stays until "Next".
    const unknownLast = serve(FOUR_WORDS);
    openPage();
    await answerFirstTwo();
    press("I know");
    press("I was wrong");
    await expectWord("brisk", "4 of 4");
    press("I don't know");
    await until(() => {
      expect(unknownLast.endedAt).toBe(ENDED_AT);
      expect(button("Next")).toBeEnabled();
    });
    await settle();
    expect(screen.getByText(/brisk-translated/)).toBeInTheDocument();
    expect(screen.queryByText(result)).not.toBeInTheDocument();
    press("Next");
    await expectResult(result);
    expect(unknownLast.requests).toEqual([READ, ANSWER, ANSWER, ANSWER, ANSWER]);
  });

  it("Scenario: End Practice shows the result so far", async () => {
    const result = "1 of 4 words: 1 right, 0 wrong, 0 don't know, 0 hints";
    // A failed end can be pressed again.
    for (const reply of ["ok", "error", "offline", "silent"] as const) {
      const server = serve(FOUR_WORDS, { endReplies: [reply] });
      const close = openPage();
      await expectWord("thimble", "1 of 4");
      press("I know");
      press("I was right");
      await expectWord("gossamer", "2 of 4");
      expect(server.endedAt).toBeNull();
      press("End Practice");
      await until(() => {
        expect(server.requests).toEqual([READ, ANSWER, END]);
      });
      if (reply !== "ok") {
        if (reply === "silent") {
          // The API may still answer within its own limit; only then does the page give up.
          await pass(API_LIMIT_MS);
          expect(screen.queryByText(SAVING_FAILED)).not.toBeInTheDocument();
          await pass(PAGE_LIMIT_MS - API_LIMIT_MS);
        }
        await expectFailure();
        await expectWord("gossamer", "2 of 4");
        expect(button("End Practice")).toBeEnabled();
        press("End Practice");
      }
      await expectResult(result);
      expect(server.endedAt).toBe(ENDED_AT);
      expect(server.requests).toEqual(reply === "ok" ? [READ, ANSWER, END] : [READ, ANSWER, END, END]);
      close();
    }
  });

  it("Scenario: Hint of an unanswered word is not counted", async () => {
    const result = "0 of 4 words: 0 right, 0 wrong, 0 don't know, 0 hints";
    const notJudged = serve(FOUR_WORDS);
    const close = openPage();
    await expectWord("thimble", "1 of 4");
    press("Show the sentence");
    press("I know");
    press("End Practice");
    await expectResult(result);
    expect(notJudged.requests).toEqual([READ, END]);
    close();

    // Judged, but never stored: the word is not answered either.
    const notStored = serve(FOUR_WORDS, { answerReplies: ["error"] });
    openPage();
    await expectWord("thimble", "1 of 4");
    press("Show the sentence");
    press("I know");
    press("I was right");
    await expectFailure();
    press("End Practice");
    await expectResult(result);
    expect(notStored.requests).toEqual([READ, ANSWER, END]);
  });

  it("Scenario: Ended session's page shows its result", async () => {
    const sessions = [
      {
        words: [
          answered(THIMBLE, "right", true),
          answered(GOSSAMER, "wrong", true),
          answered(ABHORS, "dont-know", false),
          answered(BRISK, "dont-know", false),
        ],
        result: "4 of 4 words: 1 right, 1 wrong, 2 don't know, 2 hints",
      },
      // Ended early: its unanswered words cannot be answered any more.
      {
        words: [answered(THIMBLE, "right", true), GOSSAMER, ABHORS, BRISK],
        result: "1 of 4 words: 1 right, 0 wrong, 0 don't know, 1 hint",
      },
    ];
    for (const { words, result } of sessions) {
      const server = serve(words, { endedAt: ENDED_AT });
      const close = openPage();
      await expectResult(result);
      close();
      const closeReloaded = openPage();
      await expectResult(result);
      expect(server.requests).toEqual([READ, READ]);
      closeReloaded();
    }
  });

  it("Scenario: Back to the trajectory opens Practice", async () => {
    serve([answered(THIMBLE, "right", false)], { endedAt: ENDED_AT });
    openPage();
    await expectResult("1 of 1 words: 1 right, 0 wrong, 0 don't know, 0 hints");
    fireEvent.click(screen.getByRole("link", { name: "Back to the trajectory" }));
    // The trajectory's name, and the set and the form that only Practice has.
    await until(() => {
      expect(screen.getByRole("heading", { level: 1, name: DETAIL.trajectory.name })).toBeInTheDocument();
      expect(screen.getByText("Evening")).toBeInTheDocument();
      expect(button("Create set")).toBeEnabled();
    });
    expect(screen.getByTestId("address")).toHaveAttribute("data-address", TRAJECTORY_PATH);
    expect(screen.queryByRole("link", { name: "Back to the trajectory" })).not.toBeInTheDocument();
  });

  it("Scenario: Practice page fits a phone", async () => {
    setPhone();
    addTrajectoryStyles();
    // user-event waits for timers of its own, so here the clock runs.
    vi.useRealTimers();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ delay: null });
    const tap = (name: string): Promise<unknown> => user.pointer({ keys: "[TouchA]", target: button(name) });

    const longWord = "x".repeat(60);
    const sentence = `${longWord} `.repeat(9).slice(0, 499) + ".";
    expect(sentence).toHaveLength(500);
    const long: Word = {
      wordId: `en:${longWord}`,
      word: longWord,
      translation: {
        lemma: `${longWord}y`,
        meanings: Array.from({ length: 5 }, (_, i) => ({
          partOfSpeech: "noun" as const,
          translations: [`${"m".repeat(60)}${String(i + 1)}`, "n".repeat(60)],
          hint: "h".repeat(60),
        })),
      },
      sentence,
      answer: null,
    };

    /** The page is as high as the screen and cuts off the rest; only the card scrolls, with these texts in it. */
    const expectOnlyCardScrolls = (texts: string[]): void => {
      // The test DOM leaves the shorthand `overflow` as it is, where the last value is the vertical one.
      const overflowOf = (el: Element): string => {
        const { overflow, overflowY } = getComputedStyle(el);
        return overflowY === "" ? (overflow.split(" ").at(-1) ?? "") : overflowY;
      };
      const page = screen.getByRole("main");
      expect(getComputedStyle(page).height).toBe("844px");
      expect(overflowOf(page)).toMatch(/^(hidden|clip)$/);
      const card = screen.getByRole("article");
      const scrolling = [...document.body.querySelectorAll("*")].filter((el) => /^(auto|scroll)$/.test(overflowOf(el)));
      expect(scrolling).toHaveLength(1);
      expect(card.contains(scrolling[0] ?? null)).toBe(true);
      const scrolled = (scrolling[0]?.textContent ?? "").replaceAll(/\s+/g, " ");
      for (const text of [longWord, ...texts]) expect(scrolled).toContain(text);
      // What has to stay on the screen is not in the card, where it could be scrolled away.
      const fixed = [screen.getByText(/^\d of 2$/), ...screen.getAllByRole("button"), ...screen.queryAllByRole("alert")];
      for (const el of fixed) {
        expect(el).toBeVisible();
        expect(card.contains(el), el.textContent).toBe(false);
      }
    };
    const untilEnabled = (name: string): Promise<void> =>
      until(() => {
        expect(button(name)).toBeEnabled();
      });
    const meanings = long.translation.meanings.flatMap((m) => [...m.translations, m.hint ?? ""]);
    const books = `In ${LONG_TITLE} and Project Hail Mary`;

    serve([long, { ...long, wordId: "en:second" }], { answerReplies: ["error", "ok", "error"] });
    openPage();
    await untilEnabled("Show the sentence");
    expect(screen.getByRole("heading", { name: longWord })).toBeInTheDocument();
    expectFitsPhone();
    expectOnlyCardScrolls([]);
    await tap("Show the sentence");
    expectFitsPhone();
    expectOnlyCardScrolls([sentence]);

    // The fullest page after "I don't know": the sentence, the meaning, the books and the failure.
    await tap("I don't know");
    await expectFailure();
    await settle();
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    expectFitsPhone();
    expectOnlyCardScrolls([sentence, ...meanings, books]);
    await tap("Next");
    await untilEnabled("I know");
    expect(screen.getByText("2 of 2")).toBeInTheDocument();

    // And after "I know".
    await tap("Show the sentence");
    await tap("I know");
    await tap("I was right");
    await expectFailure();
    await settle();
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    expectFitsPhone();
    expectOnlyCardScrolls([sentence, ...meanings, books]);

    // "End Practice" can be tapped too.
    await tap("End Practice");
    await until(() => {
      expect(screen.getByText("1 of 2 words: 0 right, 0 wrong, 1 don't know, 1 hint")).toBeInTheDocument();
    });
  });

  it("Scenario: Result has the sentence, the bar and the counts", async () => {
    addTrajectoryStyles("light");
    const words = Array.from({ length: 20 }, (_, i): Word => {
      const word = practiceWord(`word${String(i + 1)}`);
      if (i >= 12) return word;
      return answered(word, i < 8 ? "right" : i < 9 ? "wrong" : "dont-know", i % 3 === 0);
    });
    serve(words);
    openPage();
    await expectWord("word13", "13 of 20");
    press("End Practice");
    await expectWholeResult({
      heading: "Practice ended",
      sentence: "12 of 20 words: 8 right, 1 wrong, 3 don't know, 4 hints",
      bar: [40, 5, 15],
      counts: { right: 8, wrong: 1, "don't know": 3, hints: 4 },
    });

    // The parts can be told from each other, and none grows into the empty rest of the bar.
    const looks = barParts().map(({ el }) => {
      const { background, backgroundColor, backgroundImage, opacity, flexGrow } = getComputedStyle(el);
      expect(Number(flexGrow)).toBe(0);
      return [background, backgroundColor, backgroundImage, opacity].join(" | ");
    });
    expect(new Set(looks).size).toBe(3);

    // The counts are larger than the page's titles of 28px, and so than all its text.
    for (const name of ["right", "wrong", "don't know", "hints"]) {
      const lengths = [...getComputedStyle(countOf(name)).fontSize.matchAll(/([\d.]+)px/g)].map((m) => Number(m[1]));
      expect(Math.min(...lengths), name).toBeGreaterThan(28);
      expect(lengths, name).not.toEqual([]);
    }
  });

  it("Scenario: Finished set says so", async () => {
    // Three words, whose shares are no whole percents: the parts still fill the bar.
    serve([answered(THIMBLE, "wrong", false), answered(GOSSAMER, "dont-know", false), ABHORS]);
    openPage();
    await expectWord("abhors", "3 of 3");
    press("I know");
    press("I was right");
    await expectWholeResult({
      heading: "Set finished",
      sentence: "3 of 3 words: 1 right, 1 wrong, 1 don't know, 0 hints",
      bar: [100 / 3, 100 / 3, 100 / 3],
      counts: { right: 1, wrong: 1, "don't know": 1, hints: 0 },
    });
    expect(barParts().reduce((sum, part) => sum + part.width, 0)).toBeCloseTo(100, 1);
  });

  it("Scenario: Result without answers has an empty bar", async () => {
    serve(FOUR_WORDS);
    openPage();
    await expectWord("thimble", "1 of 4");
    press("End Practice");
    await expectWholeResult({
      heading: "Practice ended",
      sentence: "0 of 4 words: 0 right, 0 wrong, 0 don't know, 0 hints",
      bar: [0, 0, 0],
      counts: { right: 0, wrong: 0, "don't know": 0, hints: 0 },
    });
  });

  it("Scenario: Single hint is named in the singular", async () => {
    serve([answered(THIMBLE, "right", true), answered(GOSSAMER, "wrong", false)], { endedAt: ENDED_AT });
    openPage();
    await expectWholeResult({
      heading: "Set finished",
      sentence: "2 of 2 words: 1 right, 1 wrong, 0 don't know, 1 hint",
      bar: [50, 50, 0],
      counts: { right: 1, wrong: 1, "don't know": 0, hint: 1 },
    });
    expect(screen.queryByText("hints")).not.toBeInTheDocument();
  });

  it("Scenario: Practice result fits a phone", async () => {
    setPhone();
    addTrajectoryStyles();
    // The widest counts there are: three digits.
    const words = Array.from({ length: 100 }, (_, i) => answered(practiceWord(`word${String(i + 1)}`), "right", true));
    serve(words, { endedAt: ENDED_AT });
    openPage();
    await expectWholeResult({
      heading: "Set finished",
      sentence: "100 of 100 words: 100 right, 0 wrong, 0 don't know, 100 hints",
      bar: [100, 0, 0],
      counts: { right: 100, wrong: 0, "don't know": 0, hints: 100 },
    });
    expectFitsPhone();

    // Nothing around the counts cuts them off.
    const main = within(screen.getByRole("main"));
    for (const name of ["right", "wrong", "don't know", "hints"]) {
      for (const el of [main.getByText(name), countOf(name)]) {
        expect(el).toBeVisible();
        for (let at: Element | null = el; at !== null; at = at.parentElement) {
          const { overflow, overflowX, overflowY } = getComputedStyle(at);
          expect(`${overflow} ${overflowX} ${overflowY}`, name).not.toMatch(/hidden|clip|auto|scroll/);
        }
      }
    }

    // user-event waits for timers of its own, so here the clock runs.
    vi.useRealTimers();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ delay: null });
    await user.pointer({ keys: "[TouchA]", target: screen.getByRole("link", { name: "Back to the trajectory" }) });
    await until(() => {
      expect(screen.getByTestId("address")).toHaveAttribute("data-address", TRAJECTORY_PATH);
    });
  });
});
