import {
  AnswerPracticeWordRequest,
  AnswerPracticeWordResponse,
  PracticeSession,
  PracticeSessionState,
  WordLookupsResponse,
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
const sentenceOf = (word: string): string => `A sentence with ${word} there.`;

/** An unanswered word whose meaning is "<word>-translated". */
const practiceWord = (word: string, sentence: string | null = sentenceOf(word)): PracticeSessionWord => ({
  wordId: `en:${word}`,
  word,
  translation: { lemma: word, meanings: [{ partOfSpeech: "noun", translations: [`${word}-translated`], hint: null }] },
  sentence,
  answer: null,
});
const WORDS = ["thimble", "abhors", "brisk", "ulterior"].map((word) => practiceWord(word));

// ---------- The API

/** What the API does with an answer or an end: `store` it, `hold` it until `release` and store it then, or answer an `error`. */
type Reply = "store" | "hold" | "error";

type Server = {
  /** The body of every answer sent. */
  sent: AnswerPracticeWordRequest[];
  /** Lets the held request be stored. */
  release: () => void;
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** The API with an unfinished session of these words. `replies` are for the next answers and ends, in order; later ones are stored. */
function serve(replies: Reply[] = [], words: readonly PracticeSessionWord[] = WORDS): Server {
  const left = [...replies];
  const stored = new Map<string, AnswerPracticeWordRequest>();
  let ended = false;
  const server: Server = {
    sent: [],
    release: () => {
      throw new Error("No request is held");
    },
  };
  const state = (): PracticeSessionState => {
    const answers = [...stored.values()];
    const count = (result: string): number => answers.filter((a) => a.result === result).length;
    return PracticeSessionState.parse({
      endedAt: ended || answers.length === words.length ? STARTED_AT + 60_000 : null,
      result: {
        words: words.length,
        answered: answers.length,
        right: count("right"),
        wrong: count("wrong"),
        dontKnow: count("dont-know"),
        hints: answers.filter((a) => a.hintUsed).length,
      },
    });
  };
  const reply = (store: () => Response): Promise<Response> => {
    const kind = left.shift() ?? "store";
    if (kind === "error") return Promise.resolve(json({ message: "The database is away" }, 500));
    if (kind === "store") return Promise.resolve(store());
    return new Promise((resolve) => {
      server.release = () => {
        resolve(store());
      };
    });
  };
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>((input, init) => {
      const path = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://localhost")
        .pathname;
      const request = `${init?.method ?? "GET"} ${path}`;
      if (path.endsWith("/config.json")) return Promise.resolve(json(CONFIG));
      if (path.endsWith("/me")) return Promise.resolve(json({ userId: "u", email: "a@b.co" }));
      if (path.endsWith("/lookups")) return Promise.resolve(json(WordLookupsResponse.parse({ lookups: [] })));
      if (request === `GET ${SESSION_PATH}`) {
        const session = { id: SESSION_ID, setId: SET_ID, startedAt: STARTED_AT, words, ...state() };
        return Promise.resolve(json(PracticeSession.parse(session)));
      }
      if (request === `POST ${SESSION_PATH}/answers`) {
        const answer = AnswerPracticeWordRequest.parse(JSON.parse(typeof init?.body === "string" ? init.body : "null"));
        server.sent.push(answer);
        return reply(() => {
          stored.set(answer.wordId, answer);
          return json(
            AnswerPracticeWordResponse.parse({ answer: { ...answer, answeredAt: STARTED_AT + 30_000 }, session: state() }),
          );
        });
      }
      if (request === `POST ${SESSION_PATH}/end`) {
        return reply(() => {
          ended = true;
          return json(state());
        });
      }
      return Promise.resolve(json({ message: `Unexpected request ${request}` }, 500));
    }),
  );
  return server;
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
    </MemoryRouter>,
  );
  return unmount;
}

// ---------- Time, which stands still unless a test moves it

/** Lets the page's clock run on by exactly `ms`, with everything that is due meanwhile. */
const pass = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

/** Lets everything finish that needs no time, before a check that something did not happen. */
const settle = async (): Promise<void> => {
  for (let round = 0; round < 10; round += 1) await pass(0);
};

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

// ---------- The keyboard

const ARROWS = ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"] as const;
type Arrow = (typeof ARROWS)[number];
type Modifier = { key: "Alt" | "Control" | "Shift" | "Meta"; flag: "altKey" | "ctrlKey" | "shiftKey" | "metaKey" };
const ALT: Modifier = { key: "Alt", flag: "altKey" };

/** As in a browser, a key goes to what has the focus, and to the body when nothing has. */
const focused = (): Element => document.activeElement ?? document.body;

/** A key goes down, or is told again while it is held; returns whether the browser may still handle it. */
const keyDown = (key: string, init: KeyboardEventInit = {}): boolean => fireEvent.keyDown(focused(), { key, code: key, ...init });
const keyUp = (key: string, init: KeyboardEventInit = {}): boolean => fireEvent.keyUp(focused(), { key, code: key, ...init });

/** Presses an arrow key and lets it go; returns whether the browser may still handle it. */
function type(key: Arrow): boolean {
  const free = keyDown(key);
  keyUp(key);
  return free;
}

/** Presses an arrow key while the modifier is down; returns whether the browser may still handle it. */
function typeWith({ key, flag }: Modifier, arrow: Arrow): boolean {
  const held = { [flag]: true };
  const code = `${key}Left`;
  keyDown(key, { code, ...held });
  const free = keyDown(arrow, held);
  keyUp(arrow, held);
  keyUp(key, { code });
  return free;
}

/**
 * Holds an arrow key down for 3 seconds, which the browser tells again and again, without letting it
 * go. `halfway` is what happens meanwhile.
 */
async function holdFor3Seconds(key: Arrow, halfway?: () => void): Promise<void> {
  keyDown(key);
  await pass(500);
  for (let ms = 500; ms < 3_000; ms += 100) {
    if (ms === 1_500) halfway?.();
    keyDown(key, { repeat: true });
    await pass(100);
  }
}

// ---------- What the page shows

const button = (name: string): HTMLElement => screen.getByRole("button", { name });
const press = (name: string): void => {
  fireEvent.click(button(name));
};
const card = (): HTMLElement => screen.getByRole("article");

/** Waits for the word as one that is asked, and checks that it stays so. */
async function expectAsked(word: string, { sentence = false } = {}): Promise<void> {
  await until(() => {
    expect(screen.getByRole("heading", { name: word })).toBeInTheDocument();
  });
  await settle();
  expect(button("I know")).toBeEnabled();
  expect(button("I don't know")).toBeEnabled();
  expect(document.body.textContent).not.toContain("-translated");
  if (sentence) expect(card()).toHaveTextContent(sentenceOf(word));
  else expect(document.body.textContent).not.toContain("A sentence with");
}

/** Waits for the word's meaning after "I know", and checks that it stays. */
async function expectJudging(word: string): Promise<void> {
  await until(() => {
    expect(button("I was right")).toBeEnabled();
  });
  await settle();
  expect(button("I was right")).toBeEnabled();
  expect(button("I was wrong")).toBeEnabled();
  expect(card()).toHaveTextContent(`${word}-translated`);
}

/** Waits for the word's meaning after "I don't know", once nothing is being saved, and checks that it stays. */
async function expectNotKnown(word: string): Promise<void> {
  await until(() => {
    expect(button("Next")).toBeEnabled();
  });
  await settle();
  expect(button("Next")).toBeEnabled();
  expect(card()).toHaveTextContent("You said you don't know it.");
  expect(card()).toHaveTextContent(`${word}-translated`);
}

const expectFailure = (): Promise<void> =>
  until(() => {
    expect(screen.getByRole("alert")).toHaveTextContent(SAVING_FAILED);
  });

/** All that a key could change: the page's text, its buttons and the number of requests so far. */
const pageNow = (): unknown => ({
  text: document.body.textContent,
  buttons: screen.queryAllByRole<HTMLButtonElement>("button").map((b) => [b.textContent, b.disabled]),
  requests: vi.mocked(fetch).mock.calls.length,
});

/** Does this, and checks that the page is as before and asks the API for nothing. */
async function expectNoChange(action: () => void): Promise<void> {
  await settle();
  const before = pageNow();
  action();
  await settle();
  expect(pageNow()).toEqual(before);
}

const answerOf = (word: string, result: AnswerPracticeWordRequest["result"], { hintUsed = false, answerMs = 0 } = {}) => ({
  wordId: `en:${word}`,
  result,
  hintUsed,
  answerMs,
});

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Arrow keys on the practice page", () => {
  it("Scenario: Arrow keys judge the answer", async () => {
    const { sent } = serve();
    openPage();
    await expectAsked("thimble");
    await pass(1_500);
    type("ArrowRight");
    await expectJudging("thimble");
    expect(sent).toEqual([]);
    await pass(2_000);
    type("ArrowRight");

    await expectAsked("abhors");
    const right = answerOf("thimble", "right", { answerMs: 1_500 });
    expect(sent).toEqual([right]);
    type("ArrowRight");
    await expectJudging("abhors");
    expect(sent).toEqual([right]);
    type("ArrowLeft");
    await expectAsked("brisk");
    expect(sent).toEqual([right, answerOf("abhors", "wrong")]);
  });

  it("Scenario: Arrow keys judge the answer (wherever the focus is)", async () => {
    const { sent } = serve();
    openPage();
    await expectAsked("thimble");
    button("I don't know").focus();
    type("ArrowRight");
    await expectJudging("thimble");
    button("End Practice").focus();
    type("ArrowLeft");
    await expectAsked("abhors");
    button("I know").focus();
    type("ArrowLeft");
    await expectNotKnown("abhors");
    expect(sent).toEqual([answerOf("thimble", "wrong"), answerOf("abhors", "dont-know")]);
  });

  it("Scenario: Arrow keys say I don't know and go on", async () => {
    const { sent } = serve();
    openPage();
    await expectAsked("thimble");
    await pass(700);
    type("ArrowLeft");
    await expectNotKnown("thimble");
    const answer = answerOf("thimble", "dont-know", { answerMs: 700 });
    expect(sent).toEqual([answer]);
    type("ArrowLeft");
    await expectAsked("abhors");
    expect(sent).toEqual([answer]);

    type("ArrowLeft");
    await expectNotKnown("abhors");
    type("ArrowRight");
    await expectAsked("brisk");
    expect(sent).toEqual([answer, answerOf("abhors", "dont-know")]);
  });

  it("Scenario: Up key shows the sentence", async () => {
    const { sent } = serve();
    openPage();
    await expectAsked("thimble");
    type("ArrowUp");
    await expectAsked("thimble", { sentence: true });
    expect(screen.queryByRole("button", { name: "Show the sentence" })).not.toBeInTheDocument();
    // It is shown already, so there is nothing left to show.
    await expectNoChange(() => {
      type("ArrowUp");
    });
    press("I know");
    await expectJudging("thimble");
    press("I was right");

    await expectAsked("abhors");
    press("I know");
    await expectJudging("abhors");
    expect(card()).not.toHaveTextContent(sentenceOf("abhors"));
    type("ArrowUp");
    await expectJudging("abhors");
    expect(card()).toHaveTextContent(sentenceOf("abhors"));
    press("I was right");
    await expectAsked("brisk");
    expect(sent).toEqual([answerOf("thimble", "right", { hintUsed: true }), answerOf("abhors", "right")]);
  });

  it("Scenario: Up key shows the sentence (after I don't know)", async () => {
    const { sent } = serve();
    openPage();
    await expectAsked("thimble");
    press("I don't know");
    await expectNotKnown("thimble");
    type("ArrowUp");
    await expectNotKnown("thimble");
    expect(card()).toHaveTextContent(sentenceOf("thimble"));
    expect(sent).toEqual([answerOf("thimble", "dont-know")]);
  });

  it("Scenario: Up key without a sentence does nothing", async () => {
    const { sent } = serve([], [practiceWord("gossamer", null), ...WORDS]);
    openPage();
    await expectAsked("gossamer");
    const up = (): void => {
      // With nothing to show, the key stays the browser's, which may scroll a long card with it.
      expect(type("ArrowUp")).toBe(true);
    };
    await expectNoChange(up);
    // The page does listen to the keys: another one answers this same word.
    type("ArrowRight");
    await expectJudging("gossamer");
    await expectNoChange(up);
    expect(sent).toEqual([]);
    type("ArrowRight");
    await expectAsked("thimble");
    expect(sent).toEqual([answerOf("gossamer", "right")]);
  });

  it("Scenario: Down key does nothing", async () => {
    const { sent } = serve();
    openPage();
    const down = (): void => {
      expect(type("ArrowDown")).toBe(true);
    };
    const expectOffered = (word: string): void => {
      expect(button("Show the sentence")).toBeEnabled();
      expect(card()).not.toHaveTextContent(sentenceOf(word));
    };
    await expectAsked("thimble");
    expectOffered("thimble");
    await expectNoChange(down);
    await expectAsked("thimble");

    press("I know");
    await expectJudging("thimble");
    expectOffered("thimble");
    await expectNoChange(down);
    await expectJudging("thimble");
    expect(sent).toEqual([]);
    press("I was right");

    await expectAsked("abhors");
    press("I don't know");
    await expectNotKnown("abhors");
    expectOffered("abhors");
    await expectNoChange(down);
    await expectNotKnown("abhors");
    expect(sent).toEqual([answerOf("thimble", "right"), answerOf("abhors", "dont-know")]);
  });

  it("Scenario: Held key counts once", async () => {
    const server = serve(["store", "hold"]);
    openPage();
    await expectAsked("thimble");
    await holdFor3Seconds("ArrowRight");
    await expectJudging("thimble");
    expect(server.sent).toEqual([]);
    keyUp("ArrowRight");
    await expectJudging("thimble");
    expect(server.sent).toEqual([]);

    type("ArrowRight");
    await expectAsked("abhors");
    const right = answerOf("thimble", "right");
    expect(server.sent).toEqual([right]);

    // The answer is stored while the key is held, and the key goes on being told after that.
    await holdFor3Seconds("ArrowLeft", () => {
      server.release();
    });
    await expectNotKnown("abhors");
    keyUp("ArrowLeft");
    await expectNotKnown("abhors");
    type("ArrowLeft");
    await expectAsked("brisk");
    expect(server.sent).toEqual([right, answerOf("abhors", "dont-know")]);
  });

  it("Scenario: Held key counts once (into the next word)", async () => {
    const { sent } = serve();
    openPage();
    await expectAsked("thimble");
    press("I know");
    await expectJudging("thimble");
    await holdFor3Seconds("ArrowRight");
    await expectAsked("abhors");
    keyUp("ArrowRight");
    expect(sent).toEqual([answerOf("thimble", "right")]);

    press("I don't know");
    await expectNotKnown("abhors");
    await holdFor3Seconds("ArrowRight");
    await expectAsked("brisk");
    keyUp("ArrowRight");
    await expectAsked("brisk");
    expect(sent.map((a) => a.wordId)).toEqual(["en:thimble", "en:abhors"]);
  });

  it("Scenario: Held key counts once (when saving fails)", async () => {
    const { sent } = serve(["error"]);
    openPage();
    await expectAsked("thimble");
    press("I know");
    await expectJudging("thimble");
    await holdFor3Seconds("ArrowRight");
    await expectFailure();
    expect(sent).toEqual([answerOf("thimble", "right")]);
    keyUp("ArrowRight");
    type("ArrowRight");
    await expectAsked("abhors");
    expect(sent).toHaveLength(2);
  });

  it("Scenario: Keys do nothing while an answer is saved", async () => {
    const server = serve(["hold"]);
    openPage();
    await expectAsked("thimble");
    press("I know");
    await expectJudging("thimble");
    press("I was right");
    await until(() => {
      expect(server.sent).toHaveLength(1);
    });
    await expectNoChange(() => {
      for (const key of ARROWS) type(key);
    });
    server.release();
    await expectAsked("abhors");
    expect(server.sent).toEqual([answerOf("thimble", "right")]);

    // From then on they count again.
    type("ArrowRight");
    await expectJudging("abhors");
  });

  it("Scenario: Keys do nothing while an answer is saved (after I don't know)", async () => {
    const server = serve(["hold"]);
    openPage();
    await expectAsked("thimble");
    press("I don't know");
    await until(() => {
      expect(server.sent).toHaveLength(1);
    });
    await expectNoChange(() => {
      for (const key of ARROWS) type(key);
    });
    server.release();
    await expectNotKnown("thimble");
    expect(card()).not.toHaveTextContent(sentenceOf("thimble"));
    type("ArrowRight");
    await expectAsked("abhors");
    expect(server.sent).toEqual([answerOf("thimble", "dont-know")]);
  });

  it("Scenario: Keys do nothing while an answer is saved (key still held once it is stored)", async () => {
    const server = serve(["hold"]);
    openPage();
    await expectAsked("thimble");
    press("I know");
    await expectJudging("thimble");
    press("I was right");
    await until(() => {
      expect(server.sent).toHaveLength(1);
    });
    keyDown("ArrowRight");
    keyDown("ArrowRight", { repeat: true });
    server.release();
    await expectAsked("abhors");
    await expectNoChange(() => {
      keyDown("ArrowRight", { repeat: true });
      keyUp("ArrowRight");
    });
    type("ArrowRight");
    await expectJudging("abhors");
    expect(server.sent).toHaveLength(1);
  });

  it("Scenario: Keys do nothing while the session is being ended", async () => {
    const server = serve(["hold"]);
    openPage();
    await expectAsked("thimble");
    press("End Practice");
    await until(() => {
      expect(button("End Practice")).toBeDisabled();
    });
    await expectNoChange(() => {
      for (const key of ARROWS) type(key);
    });
    expect(screen.getByRole("heading", { name: "thimble" })).toBeInTheDocument();
    server.release();
    await until(() => {
      expect(screen.getByRole("link", { name: "Back to the trajectory" })).toBeInTheDocument();
    });
    expect(server.sent).toEqual([]);
  });

  it("Scenario: Keys do nothing while the session is being ended (after I don't know)", async () => {
    const server = serve(["store", "hold"]);
    openPage();
    await expectAsked("thimble");
    press("I don't know");
    await expectNotKnown("thimble");
    press("End Practice");
    await until(() => {
      expect(button("End Practice")).toBeDisabled();
    });
    await expectNoChange(() => {
      for (const key of ARROWS) type(key);
    });
    expect(screen.getByRole("heading", { name: "thimble" })).toBeInTheDocument();
    expect(server.sent).toEqual([answerOf("thimble", "dont-know")]);
  });

  it("Scenario: Keys do nothing while the session is being ended (after I know)", async () => {
    const server = serve(["error", "hold"]);
    openPage();
    await expectAsked("thimble");
    // Once ending has failed, the keys count again.
    press("End Practice");
    await expectFailure();
    type("ArrowRight");
    await expectJudging("thimble");

    press("End Practice");
    await until(() => {
      expect(button("End Practice")).toBeDisabled();
    });
    await expectNoChange(() => {
      for (const key of ARROWS) type(key);
    });
    server.release();
    await until(() => {
      expect(screen.getByRole("link", { name: "Back to the trajectory" })).toBeInTheDocument();
    });
    await expectNoChange(() => {
      for (const key of ARROWS) type(key);
    });
    expect(server.sent).toEqual([]);
  });

  it("Scenario: Arrow key sends a failed answer again", async () => {
    const { sent } = serve(["error", "store", "error", "store", "error", "store"]);
    openPage();
    await expectAsked("thimble");
    await pass(1_200);
    press("I know");
    await expectJudging("thimble");
    press("I was right");
    await expectFailure();
    await pass(3_000);
    type("ArrowRight");
    await expectAsked("abhors");
    const right = answerOf("thimble", "right", { answerMs: 1_200 });
    expect(sent).toEqual([right, right]);

    const expected = [right, right];
    for (const { word, key, next } of [
      { word: "abhors", key: "ArrowRight", next: "brisk" },
      { word: "brisk", key: "ArrowLeft", next: "ulterior" },
    ] as const) {
      await pass(800);
      press("I don't know");
      await expectFailure();
      await pass(3_000);
      type(key);
      await expectAsked(next);
      const unknown = answerOf(word, "dont-know", { answerMs: 800 });
      expected.push(unknown, unknown);
      expect(sent).toEqual(expected);
    }
  });

  it("Scenario: Arrow key sends a failed answer again (next word only once it is stored)", async () => {
    for (const { say, name, key } of [
      { say: ["I know", "I was right"], name: "I was right", key: "ArrowRight" },
      { say: ["I don't know"], name: "Next", key: "ArrowRight" },
      { say: ["I don't know"], name: "Next", key: "ArrowLeft" },
    ] as const) {
      const server = serve(["error", "hold"]);
      const close = openPage();
      await expectAsked("thimble");
      for (const answer of say) press(answer);
      await expectFailure();
      type(key);
      await until(() => {
        expect(server.sent).toHaveLength(2);
      });
      await settle();
      expect(screen.getByRole("heading", { name: "thimble" })).toBeInTheDocument();
      expect(button(name)).toBeDisabled();
      server.release();
      await expectAsked("abhors");
      close();
    }
  });

  it("Scenario: Arrow key with Alt answers nothing", async () => {
    const { sent } = serve();
    openPage();
    await expectAsked("thimble");
    await expectNoChange(() => {
      expect(typeWith(ALT, "ArrowLeft")).toBe(true);
    });
    expect(sent).toEqual([]);
    // The same key without Alt does answer.
    type("ArrowLeft");
    await expectNotKnown("thimble");
    expect(sent).toEqual([answerOf("thimble", "dont-know")]);
  });

  it("Scenario: Arrow key with Alt answers nothing (nor with Ctrl, Shift or Command, at any step)", async () => {
    const { sent } = serve();
    openPage();
    const expectAllLeftAlone = (): Promise<void> =>
      expectNoChange(() => {
        for (const modifier of [
          ALT,
          { key: "Control", flag: "ctrlKey" },
          { key: "Shift", flag: "shiftKey" },
          { key: "Meta", flag: "metaKey" },
        ] as const) {
          for (const key of ARROWS) expect(typeWith(modifier, key), `${modifier.key} and ${key}`).toBe(true);
        }
      });
    await expectAsked("thimble");
    await expectAllLeftAlone();
    type("ArrowRight");
    await expectJudging("thimble");
    await expectAllLeftAlone();
    type("ArrowRight");
    await expectAsked("abhors");
    type("ArrowLeft");
    await expectNotKnown("abhors");
    await expectAllLeftAlone();
    type("ArrowRight");
    await expectAsked("brisk");
    expect(sent).toEqual([answerOf("thimble", "right"), answerOf("abhors", "dont-know")]);
  });
});
