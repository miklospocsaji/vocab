import {
  AnswerPracticeWordRequest,
  AnswerPracticeWordResponse,
  PracticeSession,
  type PracticeAnswerResult,
  type PracticeSessionWord,
} from "@vocab/contracts";
import { act, fireEvent, render, screen } from "@testing-library/react";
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
const TRAJECTORY_ID = "11111111-1111-4111-8111-111111111111";
const SET_ID = "22222222-2222-4222-8222-222222222222";
const SESSION_ID = "33333333-3333-4333-8333-333333333333";
const SESSION_PATH = `/trajectories/${TRAJECTORY_ID}/practice-sessions/${SESSION_ID}`;
const STARTED_AT = Date.UTC(2026, 0, 2);

const SAVING_FAILED = "Saving failed. Try again.";
/** The API may take 30 seconds; the page gives up on an answer after 35. */
const API_LIMIT_MS = 30_000;
const PAGE_LIMIT_MS = 35_000;

const WORDS = ["thimble", "gossamer", "abhors", "brisk"];
const sentenceOf = (word: string): string => `A sentence with ${word} in it.`;

/**
 * What the API does with an answer: `store` it, `hold` it until `release` and store it then, answer an
 * `error`, break the connection (`offline`), or never answer (`silent`).
 */
type Reply = "store" | "hold" | "error" | "offline" | "silent";

type Server = {
  words: PracticeSessionWord[];
  /** What happens to the next answers, in order; every later answer is stored. */
  replies: Reply[];
  /** How long reading the session takes. */
  readMs: number;
  /** Every request to a practice route, as "<method> <path>". */
  requests: string[];
  /** The body of every answer sent. */
  sent: AnswerPracticeWordRequest[];
  /** Lets the held answer be stored. */
  release: () => void;
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const resultOf = (words: readonly PracticeSessionWord[]): PracticeSession["result"] => {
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

const endOf = (words: readonly PracticeSessionWord[]): number | null =>
  words.every((w) => w.answer !== null) ? STARTED_AT + 60_000 : null;

/** The API with one unfinished session of the four `WORDS`, each with a sentence. */
function serve(replies: Reply[] = []): Server {
  const server: Server = {
    words: WORDS.map((word) => ({
      wordId: `en:${word}`,
      word,
      translation: { lemma: word, meanings: [{ partOfSpeech: "noun", translations: [`${word}-translated`], hint: null }] },
      sentence: sentenceOf(word),
      answer: null,
    })),
    replies: [...replies],
    readMs: 0,
    requests: [],
    sent: [],
    release: () => {
      throw new Error("No answer is held");
    },
  };

  const store = (request: AnswerPracticeWordRequest): Response => {
    const known = server.words.find((w) => w.wordId === request.wordId);
    if (known === undefined) return json({ message: "The word is not in this practice session" }, 400);
    const answer = known.answer ?? { ...request, answeredAt: STARTED_AT + 60_000 };
    server.words = server.words.map((w) => (w === known ? { ...w, answer } : w));
    const session = { endedAt: endOf(server.words), result: resultOf(server.words) };
    return json(AnswerPracticeWordResponse.parse({ answer, session }));
  };

  const answer = (request: AnswerPracticeWordRequest, signal: AbortSignal | null | undefined): Promise<Response> => {
    switch (server.replies.shift() ?? "store") {
      case "store":
        return Promise.resolve(store(request));
      case "hold":
        return new Promise((resolve) => {
          server.release = () => {
            resolve(store(request));
          };
        });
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
    vi.fn<typeof globalThis.fetch>(async (input, init) => {
      const path = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://localhost")
        .pathname;
      const method = init?.method ?? "GET";
      if (path.endsWith("/config.json")) return json(CONFIG);
      if (path.endsWith("/me")) return json({ userId: "u", email: "a@b.co" });
      if (path.includes("/practice-")) server.requests.push(`${method} ${path}`);
      if (method === "GET" && path === SESSION_PATH) {
        if (server.readMs > 0) await new Promise((resolve) => setTimeout(resolve, server.readMs));
        return json(
          PracticeSession.parse({
            id: SESSION_ID,
            setId: SET_ID,
            startedAt: STARTED_AT,
            endedAt: endOf(server.words),
            words: server.words,
            result: resultOf(server.words),
          }),
        );
      }
      if (method === "POST" && path === `${SESSION_PATH}/answers`) {
        const request = AnswerPracticeWordRequest.parse(JSON.parse(typeof init?.body === "string" ? init.body : "null"));
        server.sent.push(request);
        return answer(request, init?.signal);
      }
      return json({ message: `Unexpected request ${method} ${path}` }, 500);
    }),
  );
  return server;
}

/** Lets the page's clock run on by exactly `ms`, with everything that is due meanwhile. */
const pass = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

/** Lets requests and renders finish until `check` holds, without any time passing on the page's clock. */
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
    </MemoryRouter>,
  );
  return unmount;
}

const button = (name: string): HTMLElement => screen.getByRole("button", { name });

/** Presses a button that is on screen; as in a browser, pressing a disabled one does nothing. */
const press = (name: string): void => {
  fireEvent.click(button(name));
};

/** A button's text without its decoration, such as an arrow, which a screen reader leaves out. */
function nameOf(el: HTMLElement): string {
  const copy = el.cloneNode(true) as HTMLElement;
  for (const decoration of copy.querySelectorAll('[aria-hidden="true"]')) decoration.remove();
  return copy.textContent.trim();
}
const buttonNames = (): string[] => screen.queryAllByRole("button").map(nameOf).sort();

/** Waits for a word of the session, shown as a fresh one: with its three buttons and nothing of its answer. */
async function expectFreshWord(word: string, progress: string): Promise<void> {
  await until(() => {
    expect(screen.getByRole("heading", { name: word })).toBeInTheDocument();
  });
  expect(screen.getByText(progress)).toBeInTheDocument();
  expect(buttonNames()).toEqual(["I know", "Show the sentence", "I don't know", "End Practice"].sort());
  for (const name of buttonNames()) expect(button(name)).toBeEnabled();
  expect(document.body.textContent).not.toContain("-translated");
  expect(document.body.textContent).not.toContain("A sentence with");
  expect(document.body.textContent).not.toContain(SAVING_FAILED);
}

/** The word is still the one on screen, with its meaning. */
const expectSameWord = (word: string, progress: string): void => {
  expect(screen.getByRole("heading", { name: word })).toBeInTheDocument();
  expect(screen.getByText(progress)).toBeInTheDocument();
  expect(screen.getByText(new RegExp(`${word}-translated`))).toBeInTheDocument();
};

const expectFailure = (): Promise<void> =>
  until(() => {
    expect(screen.getByRole("alert")).toHaveTextContent(SAVING_FAILED);
  });

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
  // The clock stands still unless a test moves it, so every measured time is exact.
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// Every case of a scenario is inside its one test: each test here is named after a scenario.
describe("Answers on the practice page", () => {
  it("Scenario: Judged answer moves to the next word", async () => {
    for (const { judgement, result } of [
      { judgement: "I was right", result: "right" },
      { judgement: "I was wrong", result: "wrong" },
    ] as const) {
      const server = serve();
      const close = openPage();
      await expectFreshWord("thimble", "1 of 4");
      await pass(1_500);
      press("I know");
      press(judgement);
      await expectFreshWord("gossamer", "2 of 4");
      expect(server.sent).toEqual([{ wordId: "en:thimble", hintUsed: false, result, answerMs: 1_500 }]);
      expect(server.requests).toEqual([`GET ${SESSION_PATH}`, `POST ${SESSION_PATH}/answers`]);
      close();
    }
  });

  it("Scenario: I don't know is sent before Next", async () => {
    const server = serve(["hold"]);
    openPage();
    await expectFreshWord("thimble", "1 of 4");
    // The browser's clock has parts of a millisecond; the API takes only whole ones.
    await pass(1_234.75);
    press("I don't know");
    await until(() => {
      expect(server.sent).toEqual([{ wordId: "en:thimble", hintUsed: false, result: "dont-know", answerMs: 1_235 }]);
    });

    // "Next" does not go on before the answer is stored.
    expect(button("Next")).toBeDisabled();
    press("Next");
    await settle();
    expectSameWord("thimble", "1 of 4");

    // Once it is stored, the meaning stays until "Next" is pressed.
    server.release();
    await until(() => {
      expect(button("Next")).toBeEnabled();
    });
    await settle();
    expectSameWord("thimble", "1 of 4");
    press("Next");
    await expectFreshWord("gossamer", "2 of 4");
    expect(server.sent).toHaveLength(1);
  });

  it("Scenario: Time stops at I know and includes the sentence", async () => {
    const server = serve();
    openPage();
    await expectFreshWord("thimble", "1 of 4");
    await pass(2_000);
    press("Show the sentence");
    // A change of the device's clock is not time that passed.
    vi.setSystemTime(Date.now() + 3_600_000);
    await pass(3_000);
    press("I know");
    await pass(10_000);
    press("I was right");
    await expectFreshWord("gossamer", "2 of 4");
    expect(server.sent).toEqual([{ wordId: "en:thimble", hintUsed: true, result: "right", answerMs: 5_000 }]);

    // The next word has a time and a hint of its own.
    await pass(800);
    press("I know");
    press("I was wrong");
    await expectFreshWord("abhors", "3 of 4");
    expect(server.sent.slice(1)).toEqual([{ wordId: "en:gossamer", hintUsed: false, result: "wrong", answerMs: 800 }]);
  });

  it("Scenario: Sentence shown after I know is not a hint", async () => {
    for (const { judgement, result } of [
      { judgement: "I was right", result: "right" },
      { judgement: "I was wrong", result: "wrong" },
    ] as const) {
      const server = serve();
      const close = openPage();
      await expectFreshWord("thimble", "1 of 4");
      await pass(4_000);
      press("I know");
      await pass(1_000);
      expect(buttonNames()).toContain("Show the sentence");
      press("Show the sentence");
      expect(document.body.textContent).toContain(sentenceOf("thimble"));
      await pass(2_000);
      press(judgement);
      await expectFreshWord("gossamer", "2 of 4");
      expect(server.sent).toEqual([{ wordId: "en:thimble", hintUsed: false, result, answerMs: 4_000 }]);
      close();
    }
  });

  it("Scenario: Sentence shown after a failed save is not a hint", async () => {
    const server = serve(["error"]);
    openPage();
    await expectFreshWord("thimble", "1 of 4");
    await pass(2_500);
    press("I don't know");
    await expectFailure();
    await pass(1_000);
    expect(buttonNames()).toContain("Show the sentence");
    press("Show the sentence");
    expect(document.body.textContent).toContain(sentenceOf("thimble"));
    expectSameWord("thimble", "1 of 4");
    await pass(2_000);
    press("Next");
    await expectFreshWord("gossamer", "2 of 4");
    const answer = { wordId: "en:thimble", hintUsed: false, result: "dont-know", answerMs: 2_500 };
    expect(server.sent).toEqual([answer, answer]);
  });

  it("Scenario: Sentence can be shown with the answer (only once the page is not saving)", async () => {
    const expectNotShownWhileSaving = async (server: Server): Promise<void> => {
      await until(() => {
        expect(server.sent).toHaveLength(1);
      });
      expect(buttonNames()).toContain("Show the sentence");
      expect(button("Show the sentence")).toBeDisabled();
      press("Show the sentence");
      await settle();
      expect(document.body.textContent).not.toContain(sentenceOf("thimble"));
      expectSameWord("thimble", "1 of 4");
    };

    // An "I don't know" stays on the page once it is stored, and then the sentence can be shown.
    const unknown = serve(["hold"]);
    const close = openPage();
    await expectFreshWord("thimble", "1 of 4");
    press("I don't know");
    await expectNotShownWhileSaving(unknown);
    unknown.release();
    await until(() => {
      expect(button("Show the sentence")).toBeEnabled();
    });
    press("Show the sentence");
    expect(document.body.textContent).toContain(sentenceOf("thimble"));
    expectSameWord("thimble", "1 of 4");
    expect(buttonNames()).toEqual(["End Practice", "Next"]);
    expect(unknown.sent).toHaveLength(1);
    close();

    // A judged answer goes on to the next word once it is stored.
    const judged = serve(["hold"]);
    openPage();
    await expectFreshWord("thimble", "1 of 4");
    press("I know");
    press("I was right");
    await expectNotShownWhileSaving(judged);
    judged.release();
    await expectFreshWord("gossamer", "2 of 4");
  });

  it("Scenario: Page waits until the answer is stored", async () => {
    const server = serve(["hold"]);
    openPage();
    await expectFreshWord("thimble", "1 of 4");
    press("I know");
    press("I was right");
    press("I was right");
    press("I was wrong");
    await until(() => {
      expect(server.sent).not.toEqual([]);
    });
    await pass(API_LIMIT_MS - 1_000);
    expectSameWord("thimble", "1 of 4");
    expect(button("End Practice")).toBeDisabled();
    press("I was right");
    press("I was wrong");
    await settle();
    expect(server.sent).toEqual([{ wordId: "en:thimble", hintUsed: false, result: "right", answerMs: 0 }]);
    expectSameWord("thimble", "1 of 4");
    expect(screen.queryByText(SAVING_FAILED)).not.toBeInTheDocument();

    server.release();
    await expectFreshWord("gossamer", "2 of 4");
    expect(server.sent).toHaveLength(1);
  });

  it("Scenario: Failed save can be sent again", async () => {
    for (const reply of ["error", "offline", "silent"] as const) {
      const server = serve([reply]);
      const close = openPage();
      await expectFreshWord("thimble", "1 of 4");
      await pass(1_000);
      press("Show the sentence");
      await pass(1_500);
      press("I know");
      press("I was right");
      await until(() => {
        expect(server.sent).toHaveLength(1);
      });
      if (reply === "silent") {
        // The API may still answer within its own limit; only then does the page give up.
        await pass(API_LIMIT_MS);
        expect(screen.queryByText(SAVING_FAILED)).not.toBeInTheDocument();
        await pass(PAGE_LIMIT_MS - API_LIMIT_MS);
      }
      await expectFailure();
      expectSameWord("thimble", "1 of 4");
      expect(button("End Practice")).toBeEnabled();

      await pass(4_000);
      press("I was right");
      await expectFreshWord("gossamer", "2 of 4");
      const answer = { wordId: "en:thimble", hintUsed: true, result: "right", answerMs: 2_500 };
      expect(server.sent).toEqual([answer, answer]);
      close();
    }
  });

  it("Scenario: Failed I don't know is sent again with Next", async () => {
    const server = serve(["error", "hold"]);
    openPage();
    await expectFreshWord("thimble", "1 of 4");
    await pass(2_500);
    press("I don't know");
    await expectFailure();
    expectSameWord("thimble", "1 of 4");
    expect(server.sent).toHaveLength(1);

    await pass(4_000);
    press("Next");
    await until(() => {
      expect(server.sent).toHaveLength(2);
    });
    await settle();
    expectSameWord("thimble", "1 of 4");

    // Once it is stored, the page goes on without another press.
    server.release();
    await expectFreshWord("gossamer", "2 of 4");
    const answer = { wordId: "en:thimble", hintUsed: false, result: "dont-know", answerMs: 2_500 };
    expect(server.sent).toEqual([answer, answer]);
  });

  it("Scenario: Reload starts the unanswered word afresh", async () => {
    const server = serve();
    const close = openPage();
    await expectFreshWord("thimble", "1 of 4");
    press("I know");
    press("I was right");
    await expectFreshWord("gossamer", "2 of 4");
    press("Show the sentence");
    // Read from the page's text: a part of the sentence may be an element of its own.
    expect(document.body.textContent).toContain(sentenceOf("gossamer"));
    await pass(7_000);
    close();

    // Reading the session again takes a while, which is not time spent on the word.
    server.readMs = 1_500;
    server.requests = [];
    openPage();
    await until(() => {
      expect(server.requests).toEqual([`GET ${SESSION_PATH}`]);
    });
    await pass(1_500);
    await expectFreshWord("gossamer", "2 of 4");
    await pass(900);
    press("I know");
    press("I was right");
    await expectFreshWord("abhors", "3 of 4");
    expect(server.sent.slice(1)).toEqual([{ wordId: "en:gossamer", hintUsed: false, result: "right", answerMs: 900 }]);
  });
});
