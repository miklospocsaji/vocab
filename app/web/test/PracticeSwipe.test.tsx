import {
  AnswerPracticeWordRequest,
  AnswerPracticeWordResponse,
  PracticeSession,
  WordLookupsResponse,
  type PracticeSessionWord,
} from "@vocab/contracts";
import { act, fireEvent, isInaccessible, render, screen, waitFor } from "@testing-library/react";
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
const TRAJECTORY_ID = "11111111-1111-4111-8111-111111111111";
const SET_ID = "22222222-2222-4222-8222-222222222222";
const SESSION_ID = "33333333-3333-4333-8333-333333333333";
const SESSION_PATH = `/trajectories/${TRAJECTORY_ID}/practice-sessions/${SESSION_ID}`;
const STARTED_AT = Date.UTC(2026, 0, 2);
const BOOK = "The Moonstone";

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

/**
 * The API with a session of these words, which stores every answer, once `ready` if that is given, but
 * fails the first `failures` times that a word's answer is sent; returns the answers that were sent.
 * Ending the session fails, once `endFails` resolves. Every word was looked up in `book`, if that is given.
 */
function serve(
  words: readonly PracticeSessionWord[] = WORDS,
  {
    ready = Promise.resolve(),
    failures = 0,
    endFails = Promise.resolve(),
    book,
  }: { ready?: Promise<void>; failures?: number; endFails?: Promise<void>; book?: string } = {},
): AnswerPracticeWordRequest[] {
  const lookups = book === undefined ? [] : [{ id: "l1", sentence: null, bookTitle: book, lookedUpAt: STARTED_AT }];
  const sent: AnswerPracticeWordRequest[] = [];
  const accepted: AnswerPracticeWordRequest[] = [];
  const state = () => {
    const count = (result: string): number => accepted.filter((a) => a.result === result).length;
    return {
      endedAt: accepted.length === words.length ? STARTED_AT + 60_000 : null,
      result: {
        words: words.length,
        answered: accepted.length,
        right: count("right"),
        wrong: count("wrong"),
        dontKnow: count("dont-know"),
        hints: accepted.filter((a) => a.hintUsed).length,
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
      if (path.endsWith("/lookups")) return Promise.resolve(json(WordLookupsResponse.parse({ lookups })));
      if (request === `GET ${SESSION_PATH}`) {
        const session = { id: SESSION_ID, setId: SET_ID, startedAt: STARTED_AT, words, ...state() };
        return Promise.resolve(json(PracticeSession.parse(session)));
      }
      if (request === `POST ${SESSION_PATH}/answers`) {
        const answer = AnswerPracticeWordRequest.parse(JSON.parse(typeof init?.body === "string" ? init.body : "null"));
        sent.push(answer);
        if (sent.filter((a) => a.wordId === answer.wordId).length <= failures)
          return Promise.resolve(json({ message: "The database is away" }, 500));
        accepted.push(answer);
        const stored = { ...answer, answeredAt: STARTED_AT + 30_000 };
        return ready.then(() => json(AnswerPracticeWordResponse.parse({ answer: stored, session: state() })));
      }
      if (request === `POST ${SESSION_PATH}/end`) return endFails.then(() => json({ message: "The database is away" }, 500));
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

// ---------- Scrolling, which the test DOM does not do: it has no layout

/** The last word in a computed `overflow` is the vertical one; the test DOM leaves the shorthand as it is. */
function scrollsDown(el: Element): boolean {
  const { overflow, overflowY } = getComputedStyle(el);
  return /^(auto|scroll)$/.test(overflowY === "" ? (overflow.split(" ").at(-1) ?? "") : overflowY);
}

const scrollerInCard = (): Element | undefined => [...document.querySelectorAll("article, article *")].find(scrollsDown);

/** Where each element is scrolled to, and which of them have yet to tell the page with a `scroll` event. */
const scrolledTo = new Map<Element, number>();
const scrollEvents = new Set<Element>();

/** Sends the `scroll` events that are due, as a browser does soon after something scrolled. */
function tellScrolled(): void {
  for (const el of scrollEvents) fireEvent.scroll(el);
  scrollEvents.clear();
}

/** Gives what scrolls in the card a height of 500px, and content that is `longer(<the card's text>)` px higher than that. */
function layOutCard(longer: (text: string) => number): void {
  const isScroller = (el: Element): boolean =>
    document.querySelector("article")?.contains(el) === true && el === scrollerInCard();
  const room = (el: Element): number => (isScroller(el) ? longer(el.textContent) : 0);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: Element) {
    return isScroller(this) ? 500 : 0;
  });
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(function (this: Element) {
    return isScroller(this) ? 500 + room(this) : 0;
  });
  vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(function (this: Element) {
    return scrolledTo.get(this) ?? 0;
  });
  vi.spyOn(Element.prototype, "scrollTop", "set").mockImplementation(function (this: Element, top: number) {
    // Anything but the card is kept as it is asked for, so that a test sees who tried to scroll the page.
    const reached = isScroller(this) ? Math.min(Math.max(0, top), room(this)) : top;
    if (reached === (scrolledTo.get(this) ?? 0)) return;
    scrolledTo.set(this, reached);
    scrollEvents.add(this);
  });
}

/** How far the card is scrolled down. */
const cardScrolledTo = (): number => scrollerInCard()?.scrollTop ?? 0;

/** Nothing but the card has scrolled, and the page is as high as the screen, with nothing to scroll to. */
function expectPageNotScrolled(): void {
  for (const [el, top] of scrolledTo) if (!card().contains(el)) expect(top).toBe(0);
  expect(window.scrollY).toBe(0);
  expect([...document.querySelectorAll("*")].filter((el) => scrollsDown(el) && !card().contains(el))).toEqual([]);
  expect(getComputedStyle(screen.getByRole("main")).height).toBe(`${String(window.innerHeight)}px`);
}

/**
 * Whether the browser takes a finger that starts on this element and goes this way, to scroll with it.
 * The `touch-action` of the element and of all around it, up to what scrolls, must allow that. It does not
 * matter whether there is anything to scroll. `pan-down` is scrolling down, so the finger goes up.
 */
function browserTakes(start: Element): (x: number, y: number) => boolean {
  const actions: string[][] = [];
  for (let at: Element | null = start; at !== null; at = at.parentElement) {
    actions.push(getComputedStyle(at).getPropertyValue("touch-action").trim().split(/\s+/));
    if (scrollsDown(at)) break;
  }
  return (x, y) => {
    const allowing =
      Math.abs(x) >= Math.abs(y) ? ["pan-x", x < 0 ? "pan-right" : "pan-left"] : ["pan-y", y < 0 ? "pan-down" : "pan-up"];
    return actions.every((action) => ["", "auto", "manipulation", ...allowing].some((value) => action.includes(value)));
  };
}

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
 * Puts a finger or the mouse on the card's word, or on `start` instead. As in a browser, a captured pointer's events go to the
 * element that captured it. Otherwise a finger's go to where it went down, and those of the mouse, once
 * it has moved, to what is under it: here the page beside the card, as after a quick movement.
 * Where `touch-action` lets the browser scroll the way a finger starts, the browser takes the pointer
 * away soon after it moved, and the finger scrolls the card until it is lifted, and the page with what is
 * left once the card cannot scroll any further.
 */
function grab(device: Device = "touch", start: Element = screen.getByRole("heading", { level: 1 })): Drag {
  captured = undefined;
  // As the styles are when the finger comes down: what changes later counts for the next one.
  const takes = device === "touch" ? browserTakes(start) : () => false;
  const scroller = scrollerInCard();
  let heldBy: "nobody yet" | "page" | "browser" = "nobody yet";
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
  const cancel = (): void => {
    fireEvent.pointerCancel(target(), pointer(0, 0));
    end();
  };
  fireEvent.pointerDown(start, pointer(1, 0));
  return {
    to: (x, y) => {
      const from = { ...at };
      // The first movement still happens on the card.
      const first = target();
      if (heldBy === "nobody yet") {
        heldBy = takes(x, y) ? "browser" : "page";
        if (heldBy === "browser") {
          Object.assign(at, { x: x / 20, y: y / 20 });
          fireEvent.pointerMove(captured ?? first, pointer(1, -1));
          cancel();
        }
      }
      if (heldBy === "browser") {
        Object.assign(at, { x, y });
        let left = from.y - y;
        if (scroller !== undefined) {
          const before = scroller.scrollTop;
          scroller.scrollTop += left;
          left -= scroller.scrollTop - before;
        }
        if (left !== 0) document.documentElement.scrollTop += left;
        tellScrolled();
        return;
      }
      Object.assign(at, { x: (from.x + x) / 2, y: (from.y + y) / 2 });
      fireEvent.pointerMove(captured ?? first, pointer(1, -1));
      tellScrolled();
      Object.assign(at, { x, y });
      fireEvent.pointerMove(target(), pointer(1, -1));
      tellScrolled();
    },
    letGo: () => {
      if (heldBy === "browser") return;
      fireEvent.pointerUp(target(), pointer(0, 0));
      end();
      tellScrolled();
    },
    cancel: () => {
      if (heldBy !== "browser") cancel();
    },
  };
}

function swipe(x: number, y: number, device: Device = "touch", start?: Element): void {
  const drag = grab(device, start);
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
function placeOfCard(of: Element = card()): { x: number; y: number } {
  const style = getComputedStyle(of);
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

/** Whether neither the element nor anything around it hides it. */
function isVisible(el: Element): boolean {
  for (let at: Element | null = el; at !== null; at = at.parentElement) {
    const { display, visibility, opacity } = getComputedStyle(at);
    if (display === "none" || visibility === "hidden" || (opacity !== "" && Number(opacity) <= 0)) return false;
  }
  return true;
}

/** Which of the buttons that a sideways swipe acts as are named on the card itself. */
function saidOnCard(): string[] {
  const textOf = (el: Element): string => el.textContent.replaceAll(/[←→]/g, "").trim();
  return ["I know", "I don't know", "I was right", "I was wrong", "Next"].filter((text) =>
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

/** All that a swipe could change: the page's text, its buttons and the number of requests so far. */
const pageNow = (): unknown => ({
  text: document.body.textContent,
  buttons: screen.getAllByRole<HTMLButtonElement>("button").map((b) => [b.textContent, b.disabled]),
  requests: vi.mocked(fetch).mock.calls.length,
});

/** Gives the word the answer with its button, and waits until its meaning is shown and nothing is being saved. */
async function answerWith(button: "I know" | "I don't know", word: string): Promise<void> {
  press(button);
  await (button === "I know" ? expectJudging(word) : expectNotKnown(word));
  await settle();
}

const answerOf = (word: string, result: string, hintUsed = false): unknown =>
  expect.objectContaining({ wordId: `en:${word}`, result, hintUsed });

/** The steps of a word: it is asked, or its answer is shown after one of these buttons. */
const STEPS = ["asked", "I know", "I don't know"] as const;

/** Opens the session's page with the first word at this step; returns what closes it. */
async function openAt(step: (typeof STEPS)[number]): Promise<() => void> {
  const close = openPage();
  await expectAsked("thimble");
  if (step !== "asked") await answerWith(step, "thimble");
  return close;
}

/** Nothing has changed since `before`, which `pageNow` gave, and the card is in its place. */
async function expectUnchanged(before: unknown): Promise<void> {
  await settle();
  expect(pageNow()).toEqual(before);
  await expectInPlace();
}

/** Waits for the word's sentence, after which it is no longer offered. */
async function expectSentence(word: string): Promise<void> {
  await waitFor(() => {
    expect(card()).toHaveTextContent(sentenceOf(word));
  });
  expect(screen.queryByRole("button", { name: "Show the sentence" })).not.toBeInTheDocument();
}

/** The text in the element that can be seen, or that a screen reader can read. */
function textToUser(root: Element): string {
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let found = "";
  while (texts.nextNode() !== null) {
    const around = texts.currentNode.parentElement;
    if (around !== null && (isVisible(around) || !isInaccessible(around))) found += texts.currentNode.nodeValue ?? "";
  }
  return found.trim();
}

/** This card was swiped away, and until the next word is there at most an empty card stands in its place. */
function expectSwipedAway(swiped: Element, word: string): void {
  const text = textToUser(document.body);
  for (const part of [word, "-translated", "A sentence with", BOOK]) expect(text).not.toContain(part);
  for (const button of screen.queryAllByRole("button", { name: /^(I was right|I was wrong|Next)$/ })) {
    expect(button).toBeDisabled();
  }
  const left = document.querySelector("article");
  if (left === null || !isVisible(left)) return;
  expect(textToUser(left)).toBe("");
  expect(placeOfCard(left)).toEqual({ x: 0, y: 0 });
  // The card itself, now empty, would be seen to slide back from where it was let go.
  if (left === swiped) expect(getComputedStyle(left).getPropertyValue("transition")).toMatch(/^(none\b.*)?$/);
}

/**
 * Swipes the card with this word this far to a side, which sends its answer, and checks that the card is
 * gone at once and stays so while nothing has come back from the API.
 */
async function swipeAway(x: number, word: string): Promise<void> {
  const swiped = card();
  swipe(x, 0);
  expectSwipedAway(swiped, word);
  await settle();
  expectSwipedAway(swiped, word);
}

/** Waits for the failure, after which the word's card is in its place again, at this step. */
async function expectBackAfterFailure(word: string, expectStep: (word: string) => Promise<void>): Promise<void> {
  expect(await screen.findByRole("alert")).toHaveTextContent("Saving failed. Try again.");
  await expectStep(word);
  expect(isVisible(screen.getByRole("heading", { name: word }))).toBe(true);
}

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
  addTrajectoryStyles();
  // A short card, unless a test lays out a longer one: the test DOM alone would scroll it past its end.
  layOutCard(() => 0);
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
  scrolledTo.clear();
  scrollEvents.clear();
  resetViewport();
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
    swipe(120, 0);
    await expectJudging("thimble");
    await settle();
    expect(sent).toEqual([]);
  });

  it("Scenario: Swipe left says I don't know", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    swipe(-120, 0);
    await expectNotKnown("thimble");
    await settle();
    expect(sent).toEqual([answerOf("thimble", "dont-know")]);
  });

  it("Scenario: Swipe up shows the sentence as a hint", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    swipe(0, -60);
    await expectSentence("thimble");
    await expectAsked("thimble", { sentence: true });
    expect(sent).toEqual([]);

    swipe(120, 0);
    await expectJudging("thimble");
    swipe(120, 0);
    await expectAsked("abhors");
    expect(sent).toEqual([answerOf("thimble", "right", true)]);
  });

  it("Scenario: Swipe down does nothing", async () => {
    for (const step of STEPS) {
      serve();
      const close = await openAt(step);
      const before = pageNow();
      for (const device of ["touch", "mouse"] as const) {
        for (const y of [60, 200]) {
          swipe(0, y, device);
          await expectUnchanged(before);
        }
      }
      close();
    }
  });

  it("Scenario: Shorter swipe springs back", async () => {
    for (const step of STEPS) {
      serve();
      const close = await openAt(step);
      const before = pageNow();
      // Each twice: what is left of one drag does not add to the next.
      for (const [x, y] of [
        [119, 0],
        [119, 0],
        [-119, 0],
        [-119, 0],
        [0, -59],
        [0, -59],
      ] as const) {
        const drag = grab();
        drag.to(x, y);
        const place = placeOfCard();
        expect([Math.sign(place.x), Math.sign(place.y)]).toEqual([Math.sign(x), Math.sign(y)]);
        drag.letGo();
        await expectUnchanged(before);
      }
      close();
    }
  });

  it("Scenario: Moving card shows what the swipe says", async () => {
    for (const device of ["touch", "mouse"] as const) {
      const sent = serve();
      const close = openPage();
      /** Drags the card to both sides, and back to its place before it is let go. */
      const expectSaid = async (right: string, left: string): Promise<void> => {
        const requests = vi.mocked(fetch).mock.calls.length;
        const drag = grab(device);
        drag.to(40, 0);
        const near = placeOfCard().x;
        expect(near).toBeGreaterThan(0);
        expect(saidOnCard()).toEqual([right]);
        drag.to(120, 0);
        expect(placeOfCard().x).toBeGreaterThan(near);
        expect(saidOnCard()).toEqual([right]);

        drag.to(-40, 0);
        const nearLeft = placeOfCard().x;
        expect(nearLeft).toBeLessThan(0);
        expect(saidOnCard()).toEqual([left]);
        drag.to(-120, 0);
        expect(placeOfCard().x).toBeLessThan(nearLeft);
        expect(saidOnCard()).toEqual([left]);

        // Nothing is answered before the card is let go.
        await settle();
        expect(saidOnCard()).toEqual([left]);
        expect(vi.mocked(fetch).mock.calls).toHaveLength(requests);
        drag.to(0, 0);
        drag.letGo();
      };
      await expectAsked("thimble");
      await expectSaid("I know", "I don't know");
      await expectAsked("thimble");

      await answerWith("I know", "thimble");
      await expectSaid("I was right", "I was wrong");
      await expectJudging("thimble");
      expect(sent).toEqual([]);
      press("I was right");

      await expectAsked("abhors");
      await answerWith("I don't know", "abhors");
      await expectSaid("Next", "Next");
      await expectNotKnown("abhors");
      expect(sent).toEqual([answerOf("thimble", "right"), answerOf("abhors", "dont-know")]);
      close();
    }
  });

  it("Scenario: Card moved further up than sideways names no answer", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    const drag = grab();
    drag.to(130, -100);
    expect(saidOnCard()).toEqual(["I know"]);
    drag.to(130, -150);
    expect(saidOnCard()).toEqual([]);
    drag.to(-130, -100);
    expect(saidOnCard()).toEqual(["I don't know"]);
    drag.to(-130, -150);
    expect(saidOnCard()).toEqual([]);
    await settle();
    expect(sent).toEqual([]);
  });

  it("Scenario: Card moved back before letting go answers nothing", async () => {
    const sent = serve();
    openPage();
    const moveBack = (): void => {
      const drag = grab();
      drag.to(120, 0);
      const far = placeOfCard().x;
      expect(far).toBeGreaterThan(0);
      drag.to(10, 0);
      expect(placeOfCard().x).toBeLessThan(far);
      drag.letGo();
    };
    await expectAsked("thimble");
    moveBack();
    await expectAsked("thimble");

    await answerWith("I know", "thimble");
    moveBack();
    await settle();
    await expectJudging("thimble");
    expect(sent).toEqual([]);
  });

  it("Scenario: Slanting swipe goes the way it moved furthest", async () => {
    const sent = serve();
    openPage();
    /** Neither far enough to the side that it moved furthest to, nor down, does anything. */
    const expectTwoDoNothing = async (): Promise<void> => {
      const before = pageNow();
      swipe(100, -70);
      await expectUnchanged(before);
      swipe(130, 150);
      await expectUnchanged(before);
    };
    await expectAsked("thimble");
    await expectTwoDoNothing();
    swipe(140, -70);
    await expectJudging("thimble");
    expect(document.body.textContent).not.toContain(sentenceOf("thimble"));

    await expectTwoDoNothing();
    swipe(130, -150);
    await expectSentence("thimble");
    await settle();
    await expectJudging("thimble");
    expect(sent).toEqual([]);
    swipe(140, -70);
    await expectAsked("abhors");
    expect(sent).toEqual([answerOf("thimble", "right")]);

    swipe(130, -150);
    await expectSentence("abhors");
    await expectAsked("abhors", { sentence: true });
    expect(sent).toHaveLength(1);
  });

  it("Scenario: Interrupted swipe answers nothing", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    const drag = grab();
    drag.to(140, 0);
    expect(placeOfCard().x).toBeGreaterThan(0);
    drag.cancel();
    await expectAsked("thimble");
    expect(sent).toEqual([]);

    // The card can be swiped again, from its place.
    swipe(119, 0);
    await expectAsked("thimble");
    swipe(120, 0);
    await expectJudging("thimble");

    const judging = grab();
    judging.to(140, 0);
    expect(placeOfCard().x).toBeGreaterThan(0);
    judging.cancel();
    await settle();
    await expectJudging("thimble");
    expect(sent).toEqual([]);
    swipe(120, 0);
    await expectAsked("abhors");
    expect(sent).toEqual([answerOf("thimble", "right")]);
  });

  it("Scenario: Mouse swipes like a finger", async () => {
    for (const device of ["touch", "mouse"] as const) {
      const sent = serve([...WORDS, practiceWord("gossamer")]);
      const close = openPage();
      // Up while the word is asked, and right at both steps.
      await expectAsked("thimble");
      swipe(0, -60, device);
      await expectSentence("thimble");
      await expectAsked("thimble", { sentence: true });
      swipe(120, 0, device);
      await expectJudging("thimble");
      expect(sent).toEqual([]);
      swipe(120, 0, device);

      // Up after "I know", and left there.
      await expectAsked("abhors");
      swipe(120, 0, device);
      await expectJudging("abhors");
      swipe(0, -60, device);
      await expectSentence("abhors");
      await expectJudging("abhors");
      swipe(-120, 0, device);

      // Up after "I don't know", and "Next" to both sides.
      await expectAsked("brisk");
      swipe(-120, 0, device);
      await expectNotKnown("brisk");
      swipe(0, -60, device);
      await expectSentence("brisk");
      await expectNotKnown("brisk");
      swipe(-120, 0, device);
      await expectAsked("ulterior");
      swipe(-120, 0, device);
      await expectNotKnown("ulterior");
      swipe(120, 0, device);
      await expectAsked("gossamer");
      expect(sent).toEqual([
        answerOf("thimble", "right", true),
        answerOf("abhors", "wrong"),
        answerOf("brisk", "dont-know"),
        answerOf("ulterior", "dont-know"),
      ]);
      close();
    }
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

  it("Scenario: Swipe up without a sentence to show does nothing", async () => {
    const sent = serve([practiceWord("gossamer", null), practiceWord("quaint", null), ...WORDS]);
    openPage();
    const expectNothingChanges = async (): Promise<void> => {
      const before = pageNow();
      // The last one also passes the limit to the right, but it went up furthest.
      for (const [x, y] of [
        [0, -60],
        [0, -200],
        [130, -150],
      ] as const) {
        swipe(x, y);
        await expectUnchanged(before);
      }
    };

    // Words that have no sentence.
    await expectAsked("gossamer");
    await expectNothingChanges();
    await answerWith("I know", "gossamer");
    await expectNothingChanges();
    press("I was right");
    await expectAsked("quaint");
    await answerWith("I don't know", "quaint");
    await expectNothingChanges();
    press("Next");

    // Words whose sentence is already shown, by the first swipe up.
    await expectAsked("thimble");
    swipe(0, -60);
    await expectSentence("thimble");
    await expectNothingChanges();
    await answerWith("I know", "thimble");
    await expectNothingChanges();
    press("I was wrong");
    await expectAsked("abhors");
    await answerWith("I don't know", "abhors");
    swipe(0, -60);
    await expectSentence("abhors");
    await expectNothingChanges();
    expect(sent).toEqual([
      answerOf("gossamer", "right"),
      answerOf("quaint", "dont-know"),
      answerOf("thimble", "wrong", true),
      answerOf("abhors", "dont-know"),
    ]);
  });
});

describe("Swiping the practice card with the answer", () => {
  it("Scenario: Swipe up shows the sentence with the answer", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    await answerWith("I know", "thimble");
    swipe(0, -60);
    await expectSentence("thimble");
    await settle();
    await expectJudging("thimble");
    expect(sent).toEqual([]);
    press("I was right");

    await expectAsked("abhors");
    await answerWith("I don't know", "abhors");
    swipe(0, -60);
    await expectSentence("abhors");
    await settle();
    await expectNotKnown("abhors");
    // A sentence shown with the answer is no hint, and showing it sends nothing.
    expect(sent).toEqual([answerOf("thimble", "right"), answerOf("abhors", "dont-know")]);
  });

  /**
   * Swipes this far to a side after "I know", which sends this result and takes the card away, and moves on
   * once the answer is stored.
   */
  async function expectJudgedBySwipe(x: number, result: string): Promise<void> {
    const { promise: ready, resolve: store } = Promise.withResolvers<undefined>();
    const sent = serve(WORDS, { ready, book: BOOK });
    openPage();
    await expectAsked("thimble");
    await answerWith("I know", "thimble");
    // All that a card can show goes away with it.
    press("Show the sentence");
    await expectSentence("thimble");
    expect(card()).toHaveTextContent(BOOK);
    const swiped = card();
    await swipeAway(x, "thimble");
    expect(sent).toEqual([answerOf("thimble", result)]);

    // Another swipe, on the empty card if there is one, is not for this word, nor for the next one.
    for (const [again, up] of [
      [x, 0],
      [-x, 0],
      [0, -60],
    ] as const) {
      const empty = document.querySelector("article");
      if (empty !== null) swipe(again, up, "touch", empty);
      await settle();
      expectSwipedAway(swiped, "thimble");
      expect(sent).toHaveLength(1);
    }
    store(undefined);
    await expectAsked("abhors");
    expect(sent).toHaveLength(1);
  }

  it("Scenario: Swipe right says I was right", async () => {
    await expectJudgedBySwipe(120, "right");
  });

  it("Scenario: Swipe left says I was wrong", async () => {
    await expectJudgedBySwipe(-120, "wrong");
  });

  it("Scenario: Swipe to either side goes on with Next", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    await answerWith("I don't know", "thimble");
    swipe(-120, 0);
    await expectAsked("abhors");
    await answerWith("I don't know", "abhors");
    swipe(120, 0);
    await expectAsked("brisk");
    expect(sent).toEqual([answerOf("thimble", "dont-know"), answerOf("abhors", "dont-know")]);
  });

  it("Scenario: Whole session is swiped to its result", async () => {
    const sent = serve(WORDS.slice(0, 3));
    openPage();
    await expectAsked("thimble");
    swipe(120, 0);
    await expectJudging("thimble");
    swipe(120, 0);
    await expectAsked("abhors");
    swipe(120, 0);
    await expectJudging("abhors");
    swipe(-120, 0);
    await expectAsked("brisk");
    swipe(-120, 0);
    await expectNotKnown("brisk");
    swipe(-120, 0);
    expect(await screen.findByText("3 of 3 words: 1 right, 1 wrong, 1 don't know, 0 hints")).toBeInTheDocument();
    expect(sent).toHaveLength(3);
  });

  /** Answers the first word only by swiping, with this result, and waits until its card is back after that failed. */
  async function expectSwipeFails(result: "right" | "dont-know"): Promise<void> {
    if (result === "right") {
      swipe(120, 0);
      await expectJudging("thimble");
      swipe(120, 0);
      await expectBackAfterFailure("thimble", expectJudging);
    } else {
      swipe(-120, 0);
      await expectBackAfterFailure("thimble", expectNotKnown);
    }
  }

  it("Scenario: Swipe sends a failed answer again", async () => {
    // The page's clock, which a test can put forward.
    const now = performance.now.bind(performance);
    let later = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now() + later);
    for (const { result, hintUsed, x } of [
      { result: "right", hintUsed: true, x: 120 },
      { result: "right", hintUsed: false, x: 120 },
      { result: "dont-know", hintUsed: true, x: -120 },
      { result: "dont-know", hintUsed: false, x: 120 },
    ] as const) {
      const { promise: ready, resolve: store } = Promise.withResolvers<undefined>();
      const sent = serve(WORDS, { ready, failures: 1, book: BOOK });
      const close = openPage();
      await expectAsked("thimble");
      if (hintUsed) press("Show the sentence");
      await expectSwipeFails(result);
      expect(sent).toEqual([answerOf("thimble", result, hintUsed)]);
      // Neither the time that passes now nor the sentence shown now counts for the answer.
      later += 5_000;
      if (!hintUsed) press("Show the sentence");

      await swipeAway(x, "thimble");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(sent).toHaveLength(2);
      expect(sent[1]).toEqual(sent[0]);
      store(undefined);
      await expectAsked("abhors");
      expect(sent).toHaveLength(2);
      close();
    }
  });

  it("Scenario: Swipe sends a failed answer again (which fails again, and then the button sends it)", async () => {
    for (const { result, name, x, expectStep } of [
      { result: "right", name: "I was right", x: 120, expectStep: expectJudging },
      { result: "dont-know", name: "Next", x: -120, expectStep: expectNotKnown },
    ] as const) {
      const { promise: ready, resolve: store } = Promise.withResolvers<undefined>();
      const sent = serve(WORDS, { ready, failures: 2 });
      const close = openPage();
      await expectAsked("thimble");
      await expectSwipeFails(result);
      swipe(x, 0);
      await waitFor(() => {
        expect(sent).toHaveLength(2);
      });
      await expectBackAfterFailure("thimble", expectStep);

      // The button swipes nothing away, so now the card stays while the answer is saved.
      press(name);
      await settle();
      expect(sent).toHaveLength(3);
      expect(screen.getByRole("button", { name })).toBeDisabled();
      expect(isVisible(screen.getByRole("heading", { name: "thimble" }))).toBe(true);
      expect(card()).toHaveTextContent("thimble-translated");
      await expectInPlace();
      store(undefined);
      await expectAsked("abhors");
      expect(sent).toEqual([sent[0], sent[0], sent[0]]);
      close();
    }
  });

  it("Scenario: One swipe does not also judge the answer", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    const drag = grab();
    drag.to(120, 0);
    drag.to(400, 0);
    drag.letGo();
    await expectJudging("thimble");
    await settle();
    await expectJudging("thimble");
    expect(sent).toEqual([]);

    swipe(120, 0);
    await expectAsked("abhors");
    expect(sent).toEqual([answerOf("thimble", "right")]);
  });

  it("Scenario: Drag counts only for the step it began in", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    const drag = grab();
    drag.to(140, 0);
    fireEvent.keyDown(document.body, { key: "ArrowRight", code: "ArrowRight" });
    fireEvent.keyUp(document.body, { key: "ArrowRight", code: "ArrowRight" });
    expect(await screen.findByRole("button", { name: "I was right" })).toBeEnabled();
    // A finger never holds quite still. Letting go would say nothing now, so the card must not promise it.
    drag.to(141, 0);
    expect(saidOnCard()).not.toContain("I was right");
    drag.letGo();
    await settle();
    await expectJudging("thimble");
    expect(sent).toEqual([]);

    // A drag that begins at this step does count for it.
    swipe(120, 0);
    await expectAsked("abhors");
    expect(sent).toEqual([answerOf("thimble", "right")]);
  });

  it("Scenario: Drag counts only for the step it began in (after I don't know)", async () => {
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    const drag = grab();
    drag.to(-140, 0);
    fireEvent.keyDown(document.body, { key: "ArrowLeft", code: "ArrowLeft" });
    fireEvent.keyUp(document.body, { key: "ArrowLeft", code: "ArrowLeft" });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();
    });
    drag.to(-141, 0);
    expect(saidOnCard()).not.toContain("Next");
    drag.letGo();
    await settle();
    await expectNotKnown("thimble");

    swipe(-120, 0);
    await expectAsked("abhors");
    expect(sent).toEqual([answerOf("thimble", "dont-know")]);
  });

  it("Scenario: Drag begun while saving does nothing once it is stored", async () => {
    const { promise: ready, resolve: store } = Promise.withResolvers<undefined>();
    const sent = serve(WORDS, { ready });
    openPage();
    await expectAsked("thimble");
    press("I don't know");
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const drag = grab();
    drag.to(-60, 0);
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    store(undefined);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();
    });
    const before = pageNow();
    drag.to(-140, 0);
    expect(saidOnCard()).toEqual([]);
    drag.letGo();
    await settle();
    await expectNotKnown("thimble");
    expect(pageNow()).toEqual(before);

    // A drag that begins now does go on.
    swipe(-140, 0);
    await expectAsked("abhors");
    expect(sent).toEqual([answerOf("thimble", "dont-know")]);
  });

  it("Scenario: Swipe while saving does nothing", async () => {
    for (const device of ["touch", "mouse"] as const) {
      const { promise: ready, resolve: store } = Promise.withResolvers<undefined>();
      const sent = serve(WORDS, { ready });
      const close = openPage();
      await expectAsked("thimble");
      await answerWith("I know", "thimble");
      press("I was right");
      await waitFor(() => {
        expect(sent).toHaveLength(1);
      });
      expect(screen.getByRole("button", { name: "Show the sentence" })).toBeDisabled();

      const before = pageNow();
      for (const [x, y] of [
        [0, -60],
        [0, -200],
        [-200, 0],
        [200, 0],
      ] as const) {
        swipe(x, y, device);
        await expectUnchanged(before);
      }

      // Nor does any of them count later, for this word or the next.
      store(undefined);
      await expectAsked("abhors");
      expect(sent).toEqual([answerOf("thimble", "right")]);

      // It was the saving that kept them from counting: now the same swipe does.
      swipe(0, -60, device);
      await expectSentence("abhors");
      close();
    }
  });

  it("Scenario: Swipe while the session is being ended does nothing", async () => {
    for (const step of STEPS) {
      const { promise: endFails, resolve: failEnd } = Promise.withResolvers<undefined>();
      const sent = serve(WORDS, { endFails });
      const close = await openAt(step);
      press("End Practice");
      await settle();
      expect(screen.getByRole("button", { name: "End Practice" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Show the sentence" })).toBeDisabled();
      const before = pageNow();
      for (const [x, y] of [
        [0, -60],
        [0, -200],
        [-200, 0],
        [200, 0],
      ] as const) {
        swipe(x, y);
        await expectUnchanged(before);
      }

      // It was the ending that kept them from counting: once that has failed, the same swipe does.
      failEnd(undefined);
      expect(await screen.findByRole("alert")).toHaveTextContent("Saving failed. Try again.");
      expect(card()).not.toHaveTextContent(sentenceOf("thimble"));
      swipe(0, -60);
      await expectSentence("thimble");
      expect(sent).toEqual(step === "I don't know" ? [answerOf("thimble", "dont-know")] : []);
      close();
    }
  });
});

describe("Swiping a practice card that scrolls", () => {
  /** Opens the first word's answer after "I know" on a phone, where it can be scrolled by 400px; returns the answers sent. */
  async function openLongAnswer(): Promise<AnswerPracticeWordRequest[]> {
    setPhone();
    layOutCard((text) => (text.includes("-translated") ? 400 : 0));
    const sent = serve();
    await openAt("I know");
    expect(cardScrolledTo()).toBe(0);
    return sent;
  }

  it("Scenario: Long answer is read to its end before up shows the sentence", async () => {
    const sent = await openLongAnswer();
    const before = pageNow();
    // The content follows the finger: up, to read on to the end.
    swipe(0, -300);
    expect(cardScrolledTo()).toBeGreaterThan(0);
    expect(cardScrolledTo()).toBeLessThan(400);
    await expectUnchanged(before);
    swipe(0, -300);
    expect(cardScrolledTo()).toBe(400);
    await expectUnchanged(before);

    // Only now is it a swipe.
    swipe(0, -60);
    await expectSentence("thimble");
    await settle();
    await expectJudging("thimble");
    expect(sent).toEqual([]);
  });

  it("Scenario: Drag that reaches the end only scrolls", async () => {
    const sent = await openLongAnswer();
    const before = pageNow();
    swipe(0, -380);
    expect(cardScrolledTo()).toBe(380);
    await expectUnchanged(before);

    // On past the end, with the finger still down.
    const drag = grab();
    drag.to(0, -20);
    expect(cardScrolledTo()).toBe(400);
    drag.to(0, -200);
    drag.letGo();
    expect(cardScrolledTo()).toBe(400);
    await expectUnchanged(before);

    // It was where the drag began that kept it from counting: from the end, it does.
    swipe(0, -200);
    await expectSentence("thimble");
    expect(sent).toEqual([]);
  });

  it("Scenario: Dragging down scrolls a long card back", async () => {
    const sent = await openLongAnswer();
    const before = pageNow();
    swipe(0, -400);
    expect(cardScrolledTo()).toBe(400);
    await expectUnchanged(before);

    // First part of the way, and then to the top and far past it with the same finger.
    swipe(0, 150);
    expect(cardScrolledTo()).toBe(250);
    await expectUnchanged(before);
    swipe(0, 500);
    expect(cardScrolledTo()).toBe(0);
    await expectUnchanged(before);

    swipe(0, 200);
    expect(cardScrolledTo()).toBe(0);
    await expectUnchanged(before);
    expect(sent).toEqual([]);
  });

  it("Scenario: Page stays in place while the card is dragged", async () => {
    setPhone();
    layOutCard((text) => (text.includes("-translated") ? 400 : 0));
    serve();
    openPage();
    const expectPageStays = async (): Promise<void> => {
      for (const y of [-300, 300]) {
        const from = cardScrolledTo();
        const drag = grab();
        drag.to(0, y);
        expectPageNotScrolled();
        drag.letGo();
        await settle();
        expectPageNotScrolled();
        // Back to where this drag began, for the next one.
        const scroller = scrollerInCard();
        if (scroller !== undefined) scroller.scrollTop = from;
      }
    };
    // The word alone is a short card, and its answer a long one.
    await expectAsked("thimble");
    await expectPageStays();
    await answerWith("I know", "thimble");
    for (const top of [0, 200, 400]) {
      const scroller = scrollerInCard();
      if (scroller === undefined) throw new Error("Nothing in the card scrolls");
      scroller.scrollTop = top;
      expect(cardScrolledTo()).toBe(top);
      await expectPageStays();
    }
  });

  it("Scenario: Sideways swipe counts although the card scrolled", async () => {
    setPhone();
    layOutCard((text) => (text.includes("-translated") ? 400 : 0));
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    await answerWith("I know", "thimble");
    expect(cardScrolledTo()).toBe(0);
    const drag = grab();
    drag.to(130, -40);
    expect(cardScrolledTo()).toBeGreaterThan(0);
    drag.letGo();
    await expectAsked("abhors");
    expect(sent).toEqual([answerOf("thimble", "right")]);
  });

  it("Scenario: Card with a long sentence still takes sideways swipes", async () => {
    setPhone();
    layOutCard((text) => (text.includes(sentenceOf("thimble")) ? 400 : 0));
    const sent = serve();
    openPage();
    await expectAsked("thimble");
    press("Show the sentence");
    await expectAsked("thimble", { sentence: true });

    swipe(0, -300);
    swipe(0, -300);
    expect(cardScrolledTo()).toBe(400);
    await expectAsked("thimble", { sentence: true });
    expectPageNotScrolled();

    swipe(120, 0);
    await expectJudging("thimble");
    expect(sent).toEqual([]);
    press("I was right");
    await expectAsked("abhors");
    expect(sent).toEqual([answerOf("thimble", "right", true)]);
  });
});
