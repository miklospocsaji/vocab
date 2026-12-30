import {
  AnswerPracticeWordRequest,
  AnswerPracticeWordResponse,
  PracticeSession,
  WordLookupsResponse,
  type PracticeSessionWord,
} from "@vocab/contracts";
import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { AuthProvider } from "../src/AuthProvider.tsx";
import type { AuthClient, CreateAuthClient } from "../src/auth.ts";
import { addTrajectoryStyles, removeTrajectoryStyles } from "./styles.ts";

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

const SENTENCE = "The thimble rang twice against the glass.";
/** The book in which every word was looked up. */
const BOOK = "Project Hail Mary";

type Word = PracticeSessionWord;

/** An unanswered word whose lemma is the word itself; its meaning is "<word>-translated". */
const practiceWord = (word: string, sentence: string | null = null, translation?: Word["translation"]): Word => ({
  wordId: `en:${word}`,
  word,
  translation: translation ?? {
    lemma: word,
    meanings: [{ partOfSpeech: "noun", translations: [`${word}-translated`], hint: null }],
  },
  sentence,
  answer: null,
});

const answeredRight = (word: Word): Word => ({
  ...word,
  answer: { wordId: word.wordId, hintUsed: false, result: "right", answerMs: 1_000, answeredAt: STARTED_AT + 1_000 },
});

const resultOf = (words: readonly Word[]): PracticeSession["result"] => {
  const answers = words.flatMap((w) => (w.answer === null ? [] : [w.answer]));
  return {
    words: words.length,
    answered: answers.length,
    right: answers.filter((a) => a.result === "right").length,
    wrong: answers.filter((a) => a.result === "wrong").length,
    dontKnow: answers.filter((a) => a.result === "dont-know").length,
    hints: answers.filter((a) => a.hintUsed).length,
  };
};

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

/** Every request to the session's routes, as "<method> <path>". */
let requests: string[] = [];

/** The API with one session; `readSession` replaces the answer to reading it. */
function stubApi(sessionWords: Word[], readSession?: () => Promise<Response>): void {
  let words = sessionWords;
  requests = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>((input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://localhost");
      const path = url.pathname;
      const method = init?.method ?? "GET";
      if (path.endsWith("/config.json")) return json(CONFIG);
      if (path.endsWith("/me")) return json({ userId: "u", email: "a@b.co" });
      if (path.includes("/practice-")) requests.push(`${method} ${path}`);
      if (path.endsWith("/lookups")) {
        const lookup = { id: "l1", sentence: SENTENCE, bookTitle: BOOK, lookedUpAt: STARTED_AT };
        return json(WordLookupsResponse.parse({ lookups: [lookup] }));
      }
      if (method === "GET" && path === SESSION_PATH) {
        return (
          readSession?.() ??
          json(
            PracticeSession.parse({
              id: SESSION_ID,
              setId: SET_ID,
              startedAt: STARTED_AT,
              endedAt: null,
              words,
              result: resultOf(words),
            }),
          )
        );
      }
      if (method === "POST" && path === `${SESSION_PATH}/answers`) {
        const sent = AnswerPracticeWordRequest.parse(JSON.parse(typeof init?.body === "string" ? init.body : "null"));
        const answer = { ...sent, answeredAt: STARTED_AT + 60_000 };
        words = words.map((w) => (w.wordId === sent.wordId ? { ...w, answer } : w));
        const endedAt = words.every((w) => w.answer !== null) ? answer.answeredAt : null;
        return json(AnswerPracticeWordResponse.parse({ answer, session: { endedAt, result: resultOf(words) } }));
      }
      return json({ message: `Unexpected request ${method} ${path}` }, 500);
    }),
  );
}

function openPage() {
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
  return render(
    <MemoryRouter initialEntries={[`/trajectories/${TRAJECTORY_ID}/practice/${SESSION_ID}`]}>
      <AuthProvider createClient={createClient}>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

const press = async (name: string | RegExp): Promise<void> => {
  await userEvent.click(await screen.findByRole("button", { name }));
};

/** Waits for the word that the card shows. */
const expectWord = async (word: string): Promise<void> => {
  expect(await screen.findByRole("heading", { name: word })).toBeInTheDocument();
};

/** All the text on the page; a sentence is read from here, since a part of it may be an element of its own. */
const pageText = (): string => document.body.textContent;

/** A button's text without its decoration, such as an arrow, which a screen reader leaves out. */
function nameOf(el: HTMLElement): string {
  const copy = el.cloneNode(true) as HTMLElement;
  for (const decoration of copy.querySelectorAll('[aria-hidden="true"]')) decoration.remove();
  return copy.textContent.trim();
}
const buttonNames = (): string[] => screen.queryAllByRole("button").map(nameOf);

/** The page has exactly these buttons, in any order. */
const expectButtons = (names: string[]): void => {
  expect(buttonNames().sort()).toEqual([...names].sort());
};

type Rgb = [number, number, number];

/** Reads a colour as `rgb(r, g, b)`, `#rrggbb`, `#rgb`, `white` or `black`: jsdom keeps names as written. */
function rgb(color: string): Rgb {
  if (color === "white") return [255, 255, 255];
  if (color === "black") return [0, 0, 0];
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color);
  if (short !== null) return rgb(`#${short.slice(1).map((d) => d + d).join("")}`);
  const hex =/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (hex !== null) return [parseInt(hex[1] ?? "", 16), parseInt(hex[2] ?? "", 16), parseInt(hex[3] ?? "", 16)];
  const parts = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(color);
  if (parts === null) throw new Error(`Not an opaque RGB colour: "${color}"`);
  return [Number(parts[1]), Number(parts[2]), Number(parts[3])];
}

/** The hue in degrees: 0 is red, 60 yellow, 120 green. */
function hue([r, g, b]: Rgb): number {
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  if (range < 64) throw new Error(`Grey has no hue: ${String(r)}, ${String(g)}, ${String(b)}`);
  const sector = max === r ? (g - b) / range : max === g ? 2 + (b - r) / range : 4 + (r - g) / range;
  return (sector * 60 + 360) % 360;
}

/** The contrast ratio of two colours as WCAG 2 defines it. */
function contrast(a: Rgb, b: Rgb): number {
  const luminance = (c: Rgb): number => {
    const [r = 0, g = 0, bl = 0] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});
afterEach(() => {
  removeTrajectoryStyles();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Practice page", () => {
  it("Scenario: Practice page of an unreadable session shows not found", async () => {
    // The API's own 404, and one without a message of the API: the status decides.
    const notFound = [
      () => json({ message: "Practice session not found" }, 404),
      () => Promise.resolve(new Response("", { status: 404 })),
    ];
    for (const answer of notFound) {
      stubApi([practiceWord("thimble", SENTENCE)], answer);
      const { unmount } = openPage();
      expect(await screen.findByText("Practice session not found")).toBeInTheDocument();
      expect(requests).toEqual([`GET ${SESSION_PATH}`]);
      expectButtons([]);
      expect(pageText()).not.toContain("thimble");
      expect(pageText()).not.toMatch(/\d+ of \d+/);
      unmount();
    }
  });

  it("Scenario: Word is shown alone with its buttons", async () => {
    const others = Array.from({ length: 20 }, (_, i) => practiceWord(`other${String(i + 1)}`, `Sentence ${String(i + 1)}.`));
    const words = others.map((w, i) => (i < 2 ? answeredRight(w) : i === 2 ? practiceWord("thimble", SENTENCE) : w));
    stubApi(words);
    openPage();
    await expectWord("thimble");
    expect(screen.getByText("3 of 20")).toBeInTheDocument();
    expectButtons(["Show the sentence", "I don't know", "I know", "End Practice"]);
    expect(pageText()).not.toContain(SENTENCE);
    expect(pageText()).not.toContain("-translated");
    expect(pageText()).not.toContain(BOOK);
    expect(pageText()).not.toMatch(/other\d|Sentence \d/);
    expect(document.body.querySelectorAll("a, nav, input, select, textarea, summary, [role=menu], [role=link]")).toHaveLength(0);
  });

  it("Scenario: Button colours come with readable text", async () => {
    const colours = (name: string): { background: Rgb; text: Rgb } => {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveTextContent(name);
      const style = getComputedStyle(button);
      return { background: rgb(style.backgroundColor), text: rgb(style.color) };
    };
    const expectReadable = (know: string, dont: string, theme: string): void => {
      const [green, red] = [colours(know), colours(dont)];
      expect(hue(green.background), `${know}, ${theme}`).toBeGreaterThanOrEqual(90);
      expect(hue(green.background), `${know}, ${theme}`).toBeLessThanOrEqual(160);
      // Red lies on both sides of 0 degrees.
      expect((hue(red.background) + 20) % 360, `${dont}, ${theme}`).toBeLessThanOrEqual(35);
      for (const { background, text } of [green, red]) {
        expect(contrast(background, text), theme).toBeGreaterThanOrEqual(4.5);
      }
    };
    for (const theme of ["light", "dark"] as const) {
      addTrajectoryStyles(theme);
      stubApi([practiceWord("thimble", SENTENCE), practiceWord("gossamer")]);
      const { unmount } = openPage();
      await expectWord("thimble");
      expectReadable("I know", "I don't know", theme);
      await press("I know");
      await screen.findByRole("button", { name: "I was right" });
      expectReadable("I was right", "I was wrong", theme);
      unmount();
      removeTrajectoryStyles();
    }
  });

  it("Scenario: Show the sentence shows the newest sentence", async () => {
    // Both the new and the old names count here: the sentence is shown the same way before and after the
    // buttons are renamed. "Word is shown alone with its buttons" checks the names themselves.
    const showSentence = /^(Show the sentence|Hint)$/;
    stubApi([practiceWord("thimble", SENTENCE), practiceWord("gossamer")]);
    openPage();
    await press(showSentence);
    await waitFor(() => {
      expect(pageText()).toContain(SENTENCE);
    });
    await expectWord("thimble");
    expect(screen.queryByRole("button", { name: showSentence })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^(I know|Got it)$/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^(I don't know|Don't know)$/ })).toBeInTheDocument();
    expect(pageText()).not.toContain("-translated");
    expect(pageText()).not.toContain(BOOK);
  });

  it("Scenario: Word without a sentence has no Show the sentence", async () => {
    stubApi([practiceWord("gossamer"), practiceWord("thimble", SENTENCE)]);
    openPage();
    await expectWord("gossamer");
    expectButtons(["I don't know", "I know", "End Practice"]);
    await press("I know");
    expect(await screen.findByText(/gossamer-translated/)).toBeInTheDocument();
    expectButtons(["I was wrong", "I was right", "End Practice"]);
  });

  it("Scenario: I know asks whether that was right", async () => {
    stubApi([practiceWord("thimble", SENTENCE), practiceWord("gossamer")]);
    openPage();
    await press("I know");
    expect(await screen.findByText("You said you know it. Were you right?")).toBeInTheDocument();
    await expectWord("thimble");
    expect(screen.getByText(/thimble-translated/)).toBeInTheDocument();
    expect(buttonNames()).toEqual(expect.arrayContaining(["I was wrong", "I was right", "End Practice"]));
    for (const gone of ["I know", "I don't know", "Next"]) expect(buttonNames()).not.toContain(gone);
    expect(requests).toEqual([`GET ${SESSION_PATH}`]);
  });

  it("Scenario: I don't know shows the meaning and Next", async () => {
    stubApi([practiceWord("thimble", SENTENCE), practiceWord("gossamer")]);
    openPage();
    await press("I don't know");
    expect(await screen.findByText("You said you don't know it.")).toBeInTheDocument();
    await expectWord("thimble");
    expect(screen.getByText(/thimble-translated/)).toBeInTheDocument();
    expect(buttonNames()).toEqual(expect.arrayContaining(["Next", "End Practice"]));
    for (const gone of ["I know", "I don't know", "I was right", "I was wrong"]) expect(buttonNames()).not.toContain(gone);
  });

  it("Scenario: Meaning is shown as on the trajectory page", async () => {
    stubApi([
      practiceWord("abhors", null, {
        lemma: "abhor",
        meanings: [
          { partOfSpeech: "verb", translations: ["utál", "gyűlöl"], hint: null },
          { partOfSpeech: "phrase", translations: ["irtózik", "undorodik"], hint: "valamitől" },
        ],
      }),
      practiceWord("gossamer"),
    ]);
    openPage();
    await press("I know");
    expect(await screen.findByText("abhors → abhor")).toBeInTheDocument();
    // The same lines as the trajectory page's panel shows for this translation.
    expect(screen.getAllByRole("listitem").map((li) => li.textContent.trim())).toEqual([
      "1. verb utál, gyűlöl",
      "2. phrase irtózik, undorodik (valamitől)",
    ]);
    expect(pageText()).not.toContain("Translate again");
  });

  it("Scenario: Shown sentence stays with the meaning", async () => {
    for (const { button, next } of [
      { button: "I know", next: "I was right" },
      { button: "I don't know", next: "Next" },
    ]) {
      stubApi([practiceWord("thimble", SENTENCE), practiceWord("gossamer")]);
      const { unmount } = openPage();
      await press("Show the sentence");
      await press(button);
      // Once the button is enabled, nothing is being saved, which could also hide "Show the sentence".
      await waitFor(() => {
        expect(screen.getByRole("button", { name: next })).toBeEnabled();
      });
      expect(screen.getByText(/thimble-translated/)).toBeInTheDocument();
      expect(pageText()).toContain(SENTENCE);
      expect(buttonNames()).not.toContain("Show the sentence");
      unmount();
    }
  });
});
