import {
  AnswerPracticeWordRequest,
  AnswerPracticeWordResponse,
  PracticeSession,
  WordLookupsResponse,
  type PracticeSessionWord,
} from "@vocab/contracts";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** The API with a session of these words, which stores every answer; returns the answers that were sent. */
function serve(words: readonly PracticeSessionWord[] = WORDS): AnswerPracticeWordRequest[] {
  const sent: AnswerPracticeWordRequest[] = [];
  const state = () => {
    const count = (result: string): number => sent.filter((a) => a.result === result).length;
    return {
      endedAt: sent.length === words.length ? STARTED_AT + 60_000 : null,
      result: {
        words: words.length,
        answered: sent.length,
        right: count("right"),
        wrong: count("wrong"),
        dontKnow: count("dont-know"),
        hints: sent.filter((a) => a.hintUsed).length,
      },
    };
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
        sent.push(answer);
        const stored = { ...answer, answeredAt: STARTED_AT + 30_000 };
        return Promise.resolve(json(AnswerPracticeWordResponse.parse({ answer: stored, session: state() })));
      }
      return Promise.resolve(json({ message: `Unexpected request ${request}` }, 500));
    }),
  );
  return sent;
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

const card = (): HTMLElement => screen.getByRole("article");

const press = (name: string): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};

// ---------- A finger or a mouse on the card

type Device = "touch" | "mouse";

/** The element that took the pointer with `setPointerCapture`, which the test DOM does not act on by itself. */
let captured: Element | undefined;

type Drag = {
  /** Moves the pointer to this distance from where it went down: right and down are positive. */
  to: (x: number, y: number) => void;
  letGo: () => void;
  /** The device takes the pointer away, as a browser does when it starts to scroll. */
  cancel: () => void;
};

/**
 * Puts a finger or the mouse on the card's word. As in a browser, a captured pointer's events go to the
 * element that captured it. Otherwise a finger's go to where it went down, and those of the mouse, once
 * it has moved, to what is under it: here the page beside the card, as after a quick movement.
 */
function grab(device: Device = "touch"): Drag {
  captured = undefined;
  const start = screen.getByRole("heading", { level: 1 });
  const at = { x: 0, y: 0 };
  const pointer = (buttons: number, button: number) => ({
    pointerId: 7,
    pointerType: device,
    isPrimary: true,
    clientX: 200 + at.x,
    clientY: 400 + at.y,
    buttons,
    button,
  });
  const target = (): Element => captured ?? (device === "touch" || (at.x === 0 && at.y === 0) ? start : document.body);
  const end = (): void => {
    if (captured !== undefined) fireEvent.lostPointerCapture(captured, pointer(0, 0));
    captured = undefined;
  };
  fireEvent.pointerDown(start, pointer(1, 0));
  return {
    to: (x, y) => {
      const from = { ...at };
      // The first movement still happens on the card.
      const first = target();
      Object.assign(at, { x: (from.x + x) / 2, y: (from.y + y) / 2 });
      fireEvent.pointerMove(captured ?? first, pointer(1, -1));
      Object.assign(at, { x, y });
      fireEvent.pointerMove(target(), pointer(1, -1));
    },
    letGo: () => {
      fireEvent.pointerUp(target(), pointer(0, 0));
      end();
    },
    cancel: () => {
      fireEvent.pointerCancel(target(), pointer(0, 0));
      end();
    },
  };
}

function swipe(x: number, y: number, device: Device = "touch"): void {
  const drag = grab(device);
  drag.to(x, y);
  drag.letGo();
}

// ---------- What the card shows

/** A length in px, as a style writes it; anything else cannot be compared here and fails the test. */
function px(length: string): number {
  const match = /^(-?\d+(?:\.\d+)?)(?:px)?$/.exec(length.trim());
  if (match === null) throw new Error(`The card is moved by "${length}", which is not a number of px`);
  return Number(match[1]);
}

/** How far the card is moved from its place, by its `translate` or the translations in its `transform`. */
function placeOfCard(): { x: number; y: number } {
  const style = getComputedStyle(card());
  const at = { x: 0, y: 0 };
  for (const [, axis, args = ""] of style.getPropertyValue("transform").matchAll(/translate(X|Y|3d)?\(([^)]*)\)/g)) {
    const [first = "0", second = "0"] = args.split(",");
    at.x += axis === "Y" ? 0 : px(first);
    at.y += axis === "Y" ? px(first) : axis === "X" ? 0 : px(second);
  }
  const translate = style.getPropertyValue("translate").trim();
  if (translate !== "" && translate !== "none") {
    const [first = "0", second = "0"] = translate.split(/\s+/);
    at.x += px(first);
    at.y += px(second);
  }
  return at;
}

/** Whether nothing between the element and the card hides it. */
function isVisible(el: Element): boolean {
  for (let at: Element | null = el; at !== null && at !== card().parentElement; at = at.parentElement) {
    const { display, visibility, opacity } = getComputedStyle(at);
    if (display === "none" || visibility === "hidden" || (opacity !== "" && Number(opacity) <= 0)) return false;
  }
  return true;
}

/** Which of the two answers can be read on the card itself. */
function saidOnCard(): string[] {
  const textOf = (el: Element): string => el.textContent.replaceAll(/[←→]/g, "").trim();
  return ["I know", "I don't know"].filter((text) =>
    [...card().querySelectorAll("*")].some(
      (el) => textOf(el) === text && isVisible(el) && ![...el.children].some((child) => textOf(child) === text),
    ),
  );
}

/** Lets everything that is due reach the page, before a check that something did not happen. */
const settle = (): Promise<void> =>
  act(async () => {
    for (let round = 0; round < 5; round += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });

const expectInPlace = (): Promise<void> =>
  waitFor(() => {
    expect(placeOfCard()).toEqual({ x: 0, y: 0 });
    expect(saidOnCard()).toEqual([]);
  });

/** Waits for the word as one that is asked, on a card in its place. */
async function expectAsked(word: string, { sentence = false } = {}): Promise<void> {
  expect(await screen.findByRole("heading", { name: word })).toBeInTheDocument();
  await settle();
  expect(screen.getByRole("button", { name: "I know" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "I don't know" })).toBeEnabled();
  expect(document.body.textContent).not.toContain("-translated");
  if (sentence) expect(card()).toHaveTextContent(sentenceOf(word));
  else expect(document.body.textContent).not.toContain("A sentence with");
  await expectInPlace();
}

/** Waits for the word's meaning after "I know", on a card in its place. */
async function expectJudging(word: string): Promise<void> {
  expect(await screen.findByRole("button", { name: "I was right" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "I was wrong" })).toBeEnabled();
  expect(card()).toHaveTextContent("You said you know it. Were you right?");
  expect(card()).toHaveTextContent(`${word}-translated`);
  await expectInPlace();
}

/** Waits for the word's meaning after "I don't know" is stored, on a card in its place. */
async function expectNotKnown(word: string): Promise<void> {
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();
  });
  expect(card()).toHaveTextContent("You said you don't know it.");
  expect(card()).toHaveTextContent(`${word}-translated`);
  await expectInPlace();
}

const answerOf = (word: string, result: string, hintUsed = false): unknown =>
  expect.objectContaining({ wordId: `en:${word}`, result, hintUsed });

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
  addTrajectoryStyles();
  const capture = (by: Element): void => {
    captured = by;
  };
  vi.spyOn(Element.prototype, "setPointerCapture").mockImplementation(function (this: Element) {
    capture(this);
  });
  vi.spyOn(Element.prototype, "hasPointerCapture").mockImplementation(function (this: Element) {
    return captured === this;
  });
  vi.spyOn(Element.prototype, "releasePointerCapture").mockImplementation(() => {
    captured = undefined;
  });
});
afterEach(() => {
  removeTrajectoryStyles();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Swiping the practice card while the word is asked", () => {
  it("Scenario: Swipe right says I know", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    swipe(80, 0);
    await expectJudging("thimble");
    await settle();
    expect(sent).toEqual([]);
  });

  it("Scenario: Swipe left says I don't know", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    swipe(-80, 0);
    await expectNotKnown("thimble");
    await settle();
    expect(sent).toEqual([answerOf("thimble", "dont-know")]);
  });

  it("Scenario: Swipe down shows the sentence as a hint", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    swipe(0, 60);
    await waitFor(() => {
      expect(card()).toHaveTextContent(sentenceOf("thimble"));
    });
    await expectAsked("thimble", { sentence: true });
    expect(screen.queryByRole("button", { name: "Show the sentence" })).not.toBeInTheDocument();
    expect(sent).toEqual([]);

    swipe(80, 0);
    await expectJudging("thimble");
    press("I was right");
    await expectAsked("abhors");
    expect(sent).toEqual([answerOf("thimble", "right", true)]);
  });

  it("Scenario: Shorter swipe springs back", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    // Each twice: what is left of one drag does not add to the next.
    for (const [x, y] of [
      [79, 0],
      [79, 0],
      [-79, 0],
      [-79, 0],
      [0, 59],
      [0, 59],
    ] as const) {
      const drag = grab();
      drag.to(x, y);
      const place = placeOfCard();
      expect([Math.sign(place.x), Math.sign(place.y)]).toEqual([Math.sign(x), Math.sign(y)]);
      drag.letGo();
      await expectAsked("thimble");
    }
    expect(sent).toEqual([]);
  });

  it("Scenario: Moving card shows what the swipe says", async () => {
    for (const device of ["touch", "mouse"] as const) {
      const sent = serve();
      const close = openPage();
      await expectAsked("thimble");
      const drag = grab(device);
      drag.to(40, 0);
      const near = placeOfCard().x;
      expect(near).toBeGreaterThan(0);
      expect(saidOnCard()).toEqual(["I know"]);
      drag.to(120, 0);
      expect(placeOfCard().x).toBeGreaterThan(near);
      expect(saidOnCard()).toEqual(["I know"]);

      drag.to(-40, 0);
      const nearLeft = placeOfCard().x;
      expect(nearLeft).toBeLessThan(0);
      expect(saidOnCard()).toEqual(["I don't know"]);
      drag.to(-120, 0);
      expect(placeOfCard().x).toBeLessThan(nearLeft);
      expect(saidOnCard()).toEqual(["I don't know"]);

      // Nothing is answered before the card is let go.
      await settle();
      expect(screen.getByRole("button", { name: "I know" })).toBeEnabled();
      expect(document.body.textContent).not.toContain("-translated");
      expect(sent).toEqual([]);
      close();
    }
  });

  it("Scenario: Card moved back before letting go answers nothing", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    const drag = grab();
    drag.to(120, 0);
    const far = placeOfCard().x;
    expect(far).toBeGreaterThan(0);
    drag.to(10, 0);
    expect(placeOfCard().x).toBeLessThan(far);
    drag.letGo();
    await expectAsked("thimble");
    expect(sent).toEqual([]);
  });

  it("Scenario: Slanting swipe goes the way it moved furthest", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    swipe(100, 70);
    await expectJudging("thimble");
    expect(document.body.textContent).not.toContain(sentenceOf("thimble"));
    press("I was right");

    await expectAsked("abhors");
    swipe(90, 150);
    await waitFor(() => {
      expect(card()).toHaveTextContent(sentenceOf("abhors"));
    });
    await expectAsked("abhors", { sentence: true });
    expect(sent).toEqual([answerOf("thimble", "right")]);
  });

  it("Scenario: Interrupted swipe answers nothing", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    const drag = grab();
    drag.to(100, 0);
    expect(placeOfCard().x).toBeGreaterThan(0);
    drag.cancel();
    await expectAsked("thimble");
    expect(sent).toEqual([]);

    // The card can be swiped again, from its place.
    swipe(79, 0);
    await expectAsked("thimble");
    swipe(80, 0);
    await expectJudging("thimble");
  });

  it("Scenario: Mouse swipes like a finger", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    swipe(80, 0, "mouse");
    await expectJudging("thimble");
    expect(sent).toEqual([]);
    press("I was right");

    await expectAsked("abhors");
    swipe(-80, 0, "mouse");
    await expectNotKnown("abhors");
    expect(sent).toEqual([answerOf("thimble", "right"), answerOf("abhors", "dont-know")]);
    press("Next");

    await expectAsked("brisk");
    swipe(0, 60, "mouse");
    await waitFor(() => {
      expect(card()).toHaveTextContent(sentenceOf("brisk"));
    });
    await expectAsked("brisk", { sentence: true });
    expect(sent).toHaveLength(2);
  });

  it("Scenario: Mouse swipes like a finger (only while its button is down)", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    const hover = (x: number): void => {
      fireEvent.pointerMove(card(), {
        pointerId: 7,
        pointerType: "mouse",
        isPrimary: true,
        clientX: x,
        clientY: 400,
        button: -1,
        buttons: 0,
      });
    };
    hover(100);
    hover(300);
    await expectAsked("thimble");

    const drag = grab("mouse");
    drag.to(50, 0);
    expect(placeOfCard().x).toBeGreaterThan(0);
    drag.letGo();
    await expectAsked("thimble");
    hover(400);
    await expectAsked("thimble");
    expect(sent).toEqual([]);
  });

  it("Scenario: Swipe down without a sentence to show does nothing", async () => {
    const sent = serve([practiceWord("gossamer", null), ...WORDS]);
    openPage();
    await expectAsked("gossamer");
    const buttons = (): (string | null)[] => screen.getAllByRole("button").map((b) => b.textContent);

    const expectNothingChanges = async (word: string, sentence: boolean): Promise<void> => {
      const before = { text: document.body.textContent, buttons: buttons(), sent: [...sent] };
      // The last one also passes the limit to the right, but it went down furthest.
      for (const [x, y] of [
        [0, 60],
        [0, 200],
        [90, 150],
      ] as const) {
        swipe(x, y);
        await expectAsked(word, { sentence });
        expect({ text: document.body.textContent, buttons: buttons(), sent }).toEqual(before);
      }
    };

    // A word that has no sentence. The same card does take a swipe that says something.
    await expectNothingChanges("gossamer", false);
    swipe(80, 0);
    await expectJudging("gossamer");
    press("I was right");

    // A word whose sentence is already shown.
    await expectAsked("thimble");
    press("Show the sentence");
    await expectNothingChanges("thimble", true);
    swipe(-80, 0);
    await expectNotKnown("thimble");
    expect(sent).toEqual([answerOf("gossamer", "right"), answerOf("thimble", "dont-know", true)]);
  });
});
