import {
  AnswerPracticeWordRequest,
  AnswerPracticeWordResponse,
  CreatePracticeSetRequest,
  PracticeSession,
  PracticeSetListResponse,
  type PracticeAnswerResult,
  type PracticeSessionWord,
  type PracticeSet,
} from "@vocab/contracts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { AuthProvider } from "../src/AuthProvider.tsx";
import type { AuthClient, CreateAuthClient } from "../src/auth.ts";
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
const SESSION_ID = "33333333-3333-4333-8333-333333333333";

const TRAJECTORY_PAGE = `/trajectories/${T1.id}`;
const PRACTICE_PAGE = `${TRAJECTORY_PAGE}/practice/${SESSION_ID}`;
const SETS_PATH = `${TRAJECTORY_PAGE}/practice-sets`;
const SESSION_PATH = `${TRAJECTORY_PAGE}/practice-sessions/${SESSION_ID}`;
const LIST = `GET ${SETS_PATH}`;
const CREATE = `POST ${SETS_PATH}`;
const READ = `GET ${SESSION_PATH}`;
const ANSWER = `POST ${SESSION_PATH}/answers`;
const startOf = (set: PracticeSet): string => `POST ${SETS_PATH}/${set.id}/sessions`;
const deleteOf = (set: PracticeSet): string => `DELETE ${SETS_PATH}/${set.id}`;

/** Half past midnight on 2 March in Budapest, while it is still 1 March in UTC. */
const CREATED_AT = Date.UTC(2026, 2, 1, 23, 30);
const CREATED_ON = "2026-03-02";
const FAILURE = "The database is away";

const EVENING: PracticeSet = {
  id: "44444444-4444-4444-8444-444444444441",
  name: "Evening",
  wordCount: 3,
  createdAt: Date.UTC(2026, 1, 20, 12),
  unfinishedSessionId: null,
};
const MORNING: PracticeSet = {
  id: "44444444-4444-4444-8444-444444444442",
  name: "Morning",
  wordCount: 1,
  createdAt: Date.UTC(2026, 1, 10, 12),
  unfinishedSessionId: null,
};
const NEW_SET_ID = "44444444-4444-4444-8444-444444444443";

const practiceWord = (word: string): PracticeSessionWord => ({
  wordId: `en:${word}`,
  word,
  translation: { lemma: word, meanings: [{ partOfSpeech: "noun", translations: [`${word}-translated`], hint: null }] },
  sentence: null,
  answer: null,
});
const WORDS = ["thimble", "gossamer", "abhors", "brisk"].map(practiceWord);

type Session = { setId: string; words: PracticeSessionWord[]; endedAt: number | null };

/** What the API holds, and what it does with some requests. */
type Server = {
  /** Newest first. */
  sets: PracticeSet[];
  /** How many words there are to choose from. */
  translatedWordCount: number;
  /** The one session there is, with the id `SESSION_ID`. */
  session: Session | null;
  /** Requests, as "<method> <path>", that get an error instead of being done. */
  failing: Set<string>;
  /** While true, answers to reading the list wait in `held`, with the sets of when they were asked for. */
  holdLists: boolean;
  held: (() => void)[];
  /** Every request to a practice route, as "<method> <path>". */
  requests: string[];
  /** The bodies of the requests to create a set. */
  creates: unknown[];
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

const sessionBody = ({ setId, words, endedAt }: Session): PracticeSession =>
  PracticeSession.parse({ id: SESSION_ID, setId, startedAt: CREATED_AT, endedAt, words, result: resultOf(words) });

/** An API with one trajectory of four translated words, and these practice sets. */
function serve(sets: PracticeSet[], session: Session | null = null): Server {
  const server: Server = {
    sets,
    translatedWordCount: WORDS.length,
    session,
    failing: new Set(),
    holdLists: false,
    held: [],
    requests: [],
    creates: [],
  };

  const list = (): Promise<Response> => {
    const { sets: listed, translatedWordCount } = server;
    const response = json(PracticeSetListResponse.parse({ sets: listed, translatedWordCount }));
    if (!server.holdLists) return Promise.resolve(response);
    return new Promise((resolve) => {
      server.held.push(() => {
        resolve(response);
      });
    });
  };

  const create = (body: unknown): Response => {
    server.creates.push(body);
    const { wordCount, name } = CreatePracticeSetRequest.parse(body);
    const set: PracticeSet = {
      id: NEW_SET_ID,
      name: name ?? `${String(wordCount)} random words`,
      wordCount,
      createdAt: CREATED_AT,
      unfinishedSessionId: null,
    };
    server.sets = [set, ...server.sets];
    return json(set, 201);
  };

  const start = (set: PracticeSet): Response => {
    server.session = { setId: set.id, words: WORDS, endedAt: null };
    server.sets = server.sets.map((s) => (s === set ? { ...s, unfinishedSessionId: SESSION_ID } : s));
    return json(sessionBody(server.session), 201);
  };

  const store = (current: Session, request: AnswerPracticeWordRequest): Response => {
    const answer = { ...request, answeredAt: CREATED_AT + 1_000 };
    const words = current.words.map((w) => (w.wordId === request.wordId ? { ...w, answer } : w));
    const endedAt = words.every((w) => w.answer !== null) ? CREATED_AT + 1_000 : null;
    server.session = { ...current, words, endedAt };
    return json(AnswerPracticeWordResponse.parse({ answer, session: { endedAt, result: resultOf(words) } }));
  };

  const practice = (request: string, body: unknown): Response | Promise<Response> => {
    if (server.failing.has(request)) return json({ message: FAILURE }, 500);
    if (request === LIST) return list();
    if (request === CREATE) return create(body);
    if (request === READ && server.session !== null) return json(sessionBody(server.session));
    if (request === ANSWER && server.session !== null) return store(server.session, AnswerPracticeWordRequest.parse(body));
    for (const set of server.sets) {
      if (request === startOf(set)) return start(set);
      if (request === deleteOf(set)) {
        server.sets = server.sets.filter((s) => s !== set);
        return new Response(null, { status: 204 });
      }
    }
    return json({ message: `Unexpected request ${request}` }, 404);
  };

  const other = (path: string): Response => {
    if (path.endsWith("/config.json")) return json(CONFIG);
    if (path.endsWith("/me")) return json({ userId: "u", email: "a@b.co" });
    if (path.endsWith("/translation-run")) return json({ run: null });
    if (path === `${TRAJECTORY_PAGE}/words`) {
      const words = WORDS.map(({ wordId, word }) => ({
        id: wordId,
        word,
        stem: word,
        lookupCount: 1,
        lastLookedUpAt: null,
        lastBookTitle: "Project Hail Mary",
        otherBookCount: 0,
        translated: true,
      }));
      return json({ words, total: words.length, translatedCount: words.length, page: 1 });
    }
    if (path === TRAJECTORY_PAGE) {
      const wordCount = server.translatedWordCount;
      const books = [{ id: "b1", title: "Project Hail Mary", wordCount }];
      return json({ trajectory: T1, bookCount: 1, wordCount, lookupCount: wordCount, books });
    }
    return json({ trajectories: [T1] });
  };

  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>((input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const path = new URL(url, "http://localhost").pathname;
      if (!path.includes("/practice-")) return Promise.resolve(other(path));
      const request = `${init?.method ?? "GET"} ${path}`;
      server.requests.push(request);
      const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      return Promise.resolve(practice(request, body));
    }),
  );
  return server;
}

/** Shows the address the app is at, next to the app. */
function Address(): ReactNode {
  return <div data-testid="address">{useLocation().pathname}</div>;
}
const address = (): string | null => screen.getByTestId("address").textContent;

/** Opens the app at an address; returns what closes the page. */
function openAt(path: string): () => void {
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
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider createClient={createClient}>
        <App />
      </AuthProvider>
      <Address />
    </MemoryRouter>,
  );
  return () => {
    // What a browser tells a page that is closed or reloaded.
    window.dispatchEvent(new Event("beforeunload"));
    window.dispatchEvent(new Event("pagehide"));
    unmount();
  };
}

/** Opens the trajectory's Practice page and waits for it to know what there is to choose from. */
async function openTrajectory(): Promise<() => void> {
  const close = openAt(TRAJECTORY_PAGE);
  await screen.findByText(/\d translated words/);
  return close;
}

const user = userEvent.setup({ delay: null });

const button = (name: string): HTMLElement => screen.getByRole("button", { name });
const numberField = (): HTMLInputElement =>
  screen.getByLabelText<HTMLInputElement>(/^Number of words/, { selector: "input" });
const nameField = (): HTMLElement => screen.getByRole("textbox", { name: /^Name/ });

/** The buttons and links in an element. */
const controlsIn = (el: HTMLElement): HTMLElement[] => [
  ...within(el).queryAllByRole("button"),
  ...within(el).queryAllByRole("link"),
];

/** The list's entry of a set: its list item or row, or else the nearest element around its name that has a button. */
function entryOf(name: string): HTMLElement {
  const shownName = screen.getByText(name);
  const item = shownName.closest<HTMLElement>("li, tr, [role=listitem]");
  if (item !== null) return item;
  let entry = shownName;
  while (controlsIn(entry).length === 0 && entry.parentElement !== null) entry = entry.parentElement;
  return entry;
}

/** The "Practise", "Continue" or "Delete" of a set; undefined when the set does not offer it. */
const findIn = (setName: string, label: "Practise" | "Continue" | "Delete"): HTMLElement | undefined =>
  controlsIn(entryOf(setName)).find((c) => (c.getAttribute("aria-label") ?? c.textContent).startsWith(label));

function controlOf(setName: string, label: "Practise" | "Continue" | "Delete"): HTMLElement {
  const control = findIn(setName, label);
  if (control === undefined) throw new Error(`The set "${setName}" has no "${label}"`);
  return control;
}

/** Checks that exactly these sets are listed, in this order; no confirmation may be open. */
function expectSets(names: string[]): void {
  const shownNames = names.map((name) => screen.getByText(name));
  for (const [i, el] of shownNames.slice(1).entries()) {
    const position = shownNames[i]?.compareDocumentPosition(el) ?? 0;
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING, `"${names[i] ?? ""}" is above "${names[i + 1] ?? ""}"`).not.toBe(0);
  }
  expect(screen.queryAllByRole("button", { name: /^Delete/ })).toHaveLength(names.length);
}
const untilSets = (names: string[]): Promise<void> =>
  waitFor(() => {
    expectSets(names);
  });

const confirmations = (): HTMLElement[] =>
  screen.queryAllByRole("group").filter((group) => group.textContent.includes("Delete practice set"));

/** Presses a set's "Delete" and returns the confirmation it opens. */
async function pressDelete(setName: string): Promise<HTMLElement> {
  await user.click(controlOf(setName, "Delete"));
  await waitFor(() => {
    expect(confirmations()).toHaveLength(1);
  });
  const [confirmation] = confirmations();
  if (confirmation === undefined) throw new Error("No confirmation is open");
  expect(confirmation).toHaveTextContent(`Delete practice set ${setName}?`);
  expect(confirmation).toBeVisible();
  return confirmation;
}

const deletesIn = (server: Server): string[] => server.requests.filter((r) => r.startsWith("DELETE "));

/** Lets everything finish that is under way, before a check that something did not happen. */
const settle = async (): Promise<void> => {
  for (let round = 0; round < 5; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

/** Lets the oldest held answer to reading the list arrive. */
async function releaseList(server: Server): Promise<void> {
  const release = server.held.shift();
  if (release === undefined) throw new Error("The list was not read");
  release();
  await settle();
}
const untilHeld = (server: Server, count: number): Promise<void> =>
  waitFor(() => {
    expect(server.held).toHaveLength(count);
  });

/** Vitest leaves imported CSS empty, so this puts the stylesheets in the document, in the order of `main.tsx`. */
function addStyles(): void {
  for (const file of ["design.css", "Header.css", "TrajectoryTabs.css", "TrajectoryLayout.css"]) {
    const style = document.createElement("style");
    style.dataset["test"] = file;
    style.textContent = readFileSync(join(import.meta.dirname, "../src", file), "utf8");
    document.head.append(style);
  }
}

const originalTz = process.env["TZ"];

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
  process.env["TZ"] = "Europe/Budapest";
});
afterEach(() => {
  for (const style of document.head.querySelectorAll("style[data-test]")) style.remove();
  resetViewport();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  if (originalTz === undefined) delete process.env["TZ"];
  else process.env["TZ"] = originalTz;
});

// Every case of a scenario is inside its one test: each test here is named after a scenario.
describe("The list of sets on the Practice page", () => {
  it("Scenario: Created set appears first in the list", async () => {
    const server = serve([EVENING, MORNING]);
    const close = await openTrajectory();
    await untilSets(["Evening", "Morning"]);
    expect(entryOf("Evening")).toHaveTextContent("3 words");
    expect(entryOf("Morning")).toHaveTextContent("1 word");
    expect(entryOf("Morning")).not.toHaveTextContent("1 words");
    const heading = screen.getByRole("heading", { name: T1.name });

    // The set is there as soon as it is created, before the list has been read again.
    server.holdLists = true;
    await user.type(numberField(), "4");
    await user.click(button("Create set"));
    await untilSets(["4 random words", "Evening", "Morning"]);
    expect(server.creates).toEqual([{ wordCount: 4 }]);
    const entry = entryOf("4 random words");
    expect(entry).toHaveTextContent("4 words");
    expect(entry).toHaveTextContent(CREATED_ON);
    expect(controlOf("4 random words", "Practise")).toBeEnabled();
    expect(controlOf("4 random words", "Delete")).toBeEnabled();
    expect(findIn("4 random words", "Continue")).toBeUndefined();

    await untilHeld(server, 1);
    await releaseList(server);
    expectSets(["4 random words", "Evening", "Morning"]);
    // The page was not loaded anew: its heading is still the same element.
    expect(heading).toBeInTheDocument();
    close();

    // An older answer, asked for before the set was created, does not take it away again.
    const slow = serve([EVENING, MORNING]);
    await openTrajectory();
    await untilSets(["Evening", "Morning"]);
    slow.holdLists = true;
    await pressDelete("Morning");
    await user.click(button("Yes, delete"));
    await untilHeld(slow, 1);
    await user.type(numberField(), "4");
    await user.click(button("Create set"));
    await untilHeld(slow, 2);
    await releaseList(slow);
    expectSets(["4 random words", "Evening"]);
    await releaseList(slow);
    expectSets(["4 random words", "Evening"]);
  });

  it("Scenario: Practise opens a session on its own page", async () => {
    const server = serve([EVENING, MORNING]);
    const close = await openTrajectory();
    await untilSets(["Evening", "Morning"]);
    await user.click(controlOf("Morning", "Practise"));
    expect(await screen.findByText("1 of 4")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "thimble" })).toBeInTheDocument();
    expect(address()).toBe(PRACTICE_PAGE);
    expect(server.session?.setId).toBe(MORNING.id);
    expect(server.requests.filter((r) => r.startsWith("POST "))).toEqual([startOf(MORNING)]);
    close();

    // A failed start says so on the trajectory page, and can be tried again.
    const failing = serve([EVENING, MORNING]);
    failing.failing.add(startOf(EVENING));
    await openTrajectory();
    await untilSets(["Evening", "Morning"]);
    await user.click(controlOf("Evening", "Practise"));
    expect(await screen.findByText(FAILURE)).toBeInTheDocument();
    expect(address()).toBe(TRAJECTORY_PAGE);
    failing.failing.clear();
    await user.click(controlOf("Evening", "Practise"));
    expect(await screen.findByText("1 of 4")).toBeInTheDocument();
    expect(address()).toBe(PRACTICE_PAGE);
  });

  it("Scenario: Unfinished session shows Continue", async () => {
    const answer = { wordId: "en:thimble", hintUsed: false, result: "right", answerMs: 1_000, answeredAt: CREATED_AT } as const;
    const words = WORDS.map((w) => (w.wordId === answer.wordId ? { ...w, answer } : w));
    const server = serve([EVENING, { ...MORNING, unfinishedSessionId: SESSION_ID }], {
      setId: MORNING.id,
      words,
      endedAt: null,
    });
    await openTrajectory();
    await untilSets(["Evening", "Morning"]);
    expect(findIn("Morning", "Practise")).toBeUndefined();
    expect(findIn("Evening", "Continue")).toBeUndefined();
    expect(controlOf("Evening", "Practise")).toBeEnabled();

    await user.click(controlOf("Morning", "Continue"));
    expect(await screen.findByText("2 of 4")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "gossamer" })).toBeInTheDocument();
    expect(address()).toBe(PRACTICE_PAGE);
    await settle();
    expect(server.requests.filter((r) => !r.startsWith("GET "))).toEqual([]);
  });

  it("Scenario: Continue is the main button of an unfinished set", async () => {
    serve([{ ...EVENING, unfinishedSessionId: SESSION_ID }, MORNING], { setId: EVENING.id, words: WORDS, endedAt: null });
    await openTrajectory();
    await untilSets(["Evening", "Morning"]);
    // The styles of the buttons are the design system's classes.
    expect(controlOf("Evening", "Continue")).toHaveClass("btn", "main");
    expect(controlOf("Morning", "Practise")).toHaveClass("btn");
    expect(controlOf("Morning", "Practise")).not.toHaveClass("main");
    // "Continue" is the only main button of the list, and the list says why.
    const list = entryOf("Evening").closest("ul");
    expect(list?.querySelectorAll(".btn.main")).toHaveLength(1);
    expect(entryOf("Evening")).toHaveTextContent("Unfinished");
    expect(entryOf("Morning")).not.toHaveTextContent("Unfinished");
    // The page's two parts: the list, and the form.
    expect(screen.getByRole("heading", { level: 2, name: "Practice sets" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "New set" }).closest(".sheet")).toContainElement(numberField());
  });

  it("Scenario: Closed page leaves the session unfinished", async () => {
    const server = serve([EVENING]);
    const closeFirst = await openTrajectory();
    await untilSets(["Evening"]);
    await user.click(controlOf("Evening", "Practise"));
    await screen.findByText("1 of 4");
    await user.click(button("Got it"));
    await user.click(button("I was right"));
    await screen.findByText("2 of 4");
    closeFirst();

    // Opened again at its own address, as a reload does, and closed again.
    const closeReloaded = openAt(PRACTICE_PAGE);
    expect(await screen.findByText("2 of 4")).toBeInTheDocument();
    closeReloaded();
    await settle();
    expect(server.session?.endedAt).toBeNull();
    expect(server.requests.filter((r) => r.startsWith("POST "))).toEqual([startOf(EVENING), ANSWER]);

    await openTrajectory();
    await untilSets(["Evening"]);
    expect(controlOf("Evening", "Continue")).toBeEnabled();
    expect(findIn("Evening", "Practise")).toBeUndefined();
  });

  it("Scenario: Delete asks for confirmation in the page", async () => {
    const dialogs = { confirm: vi.fn(() => true), alert: vi.fn(), prompt: vi.fn(() => null) };
    for (const [name, dialog] of Object.entries(dialogs)) vi.stubGlobal(name, dialog);
    const server = serve([EVENING, MORNING]);
    await openTrajectory();
    await untilSets(["Evening", "Morning"]);
    expect(confirmations()).toEqual([]);

    const confirmation = await pressDelete("Evening");
    expect(within(confirmation).getByRole("button", { name: "Yes, delete" })).toBeEnabled();
    expect(within(confirmation).getByRole("button", { name: "Cancel" })).toBeEnabled();
    await settle();
    expect(deletesIn(server)).toEqual([]);
    for (const dialog of Object.values(dialogs)) expect(dialog).not.toHaveBeenCalled();
    expect(screen.getAllByText("Evening")).not.toEqual([]);
    expect(screen.getByText("Morning")).toBeInTheDocument();
  });

  it("Scenario: Confirmed delete removes the set", async () => {
    const server = serve([EVENING, MORNING]);
    const close = await openTrajectory();
    await untilSets(["Evening", "Morning"]);
    const heading = screen.getByRole("heading", { name: T1.name });

    // The set is gone as soon as it is deleted, before the list has been read again.
    server.holdLists = true;
    await pressDelete("Evening");
    await user.click(button("Yes, delete"));
    await untilSets(["Morning"]);
    expect(screen.queryByText("Evening")).not.toBeInTheDocument();
    expect(confirmations()).toEqual([]);
    expect(deletesIn(server)).toEqual([deleteOf(EVENING)]);
    await untilHeld(server, 1);
    await releaseList(server);
    expectSets(["Morning"]);
    expect(heading).toBeInTheDocument();
    close();

    // An older answer, asked for before the set was deleted, does not bring it back.
    const slow = serve([EVENING, MORNING]);
    const closeSlow = await openTrajectory();
    await untilSets(["Evening", "Morning"]);
    slow.holdLists = true;
    await user.type(numberField(), "4");
    await user.click(button("Create set"));
    await untilHeld(slow, 1);
    await untilSets(["4 random words", "Evening", "Morning"]);
    await pressDelete("Evening");
    await user.click(button("Yes, delete"));
    await untilHeld(slow, 2);
    await releaseList(slow);
    expect(screen.queryByText("Evening")).not.toBeInTheDocument();
    await releaseList(slow);
    expectSets(["4 random words", "Morning"]);
    closeSlow();

    // Only an answer of 204 removes the set.
    const failing = serve([EVENING, MORNING]);
    failing.failing.add(deleteOf(EVENING));
    await openTrajectory();
    await untilSets(["Evening", "Morning"]);
    await pressDelete("Evening");
    await user.click(button("Yes, delete"));
    await waitFor(() => {
      expect(deletesIn(failing)).toEqual([deleteOf(EVENING)]);
    });
    await settle();
    expect(screen.getAllByText("Evening")).not.toEqual([]);
  });

  it("Scenario: Cancelled delete keeps the set", async () => {
    const server = serve([EVENING, MORNING]);
    await openTrajectory();
    await untilSets(["Evening", "Morning"]);
    const confirmation = await pressDelete("Evening");
    await user.click(within(confirmation).getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(confirmations()).toEqual([]);
    });
    expect(screen.queryByRole("button", { name: "Yes, delete" })).not.toBeInTheDocument();
    await settle();
    expectSets(["Evening", "Morning"]);
    expect(deletesIn(server)).toEqual([]);
    // The focus is not lost with the confirmation: it goes back to where the user came from.
    expect(controlOf("Evening", "Delete")).toHaveFocus();
  });

  it("Scenario: Practice section fits a phone", async () => {
    setPhone();
    addStyles();
    const tap = (target: HTMLElement): Promise<unknown> => user.pointer({ keys: "[TouchA]", target });
    const longName = "x".repeat(60);
    const server = serve([{ ...EVENING, name: longName }, { ...MORNING, unfinishedSessionId: SESSION_ID }]);
    // Enough for every button of the sheet to be enabled.
    server.translatedWordCount = 30;
    await openTrajectory();
    await untilSets([longName, "Morning"]);
    const section = screen.getByRole("main");
    const wrapsAnywhere = (el: Element | null): boolean =>
      el !== null && (getComputedStyle(el).overflowWrap === "anywhere" || wrapsAnywhere(el.parentElement));

    // The test DOM has no layout, so this checks the styles that decide the widths and the tap targets.
    const expectFitsPhone = (): void => {
      for (const el of section.querySelectorAll<HTMLElement>("*")) {
        const style = getComputedStyle(el);
        for (const width of [style.width, style.minWidth]) {
          if (width.endsWith("px")) expect(parseFloat(width)).toBeLessThanOrEqual(390);
        }
        expect(Number(el.getAttribute("width") ?? "0")).toBeLessThanOrEqual(390);
        expect(style.whiteSpace).not.toMatch(/^(nowrap|pre)$/);
        if (/flex$/.test(style.display) && !style.flexDirection.startsWith("column") && el.children.length > 1) {
          expect(style.flexWrap).toBe("wrap");
        }
        // Text without a space to break at wraps anywhere; the style is inherited.
        const ownText = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join("");
        if (/\S{30}/.test(ownText)) expect(wrapsAnywhere(el), `"${ownText.slice(0, 40)}…" wraps`).toBe(true);
      }
      const fields = [numberField(), nameField()];
      for (const field of fields) {
        const { width, maxWidth } = getComputedStyle(field);
        expect([width, maxWidth], "the field is no wider than its place").toContain("100%");
      }
      for (const control of [...fields, ...controlsIn(section)]) {
        const { display, minHeight } = getComputedStyle(control);
        expect(control).toBeVisible();
        expect(control).toBeEnabled();
        expect(parseFloat(minHeight)).toBeGreaterThanOrEqual(44);
        // A minimum height has no effect on an inline element, which a link is by default.
        if (control.tagName === "A") expect(display).not.toBe("inline");
      }
    };
    expectFitsPhone();

    await tap(controlOf(longName, "Delete"));
    await waitFor(() => {
      expect(confirmations()).toHaveLength(1);
    });
    expect(confirmations()[0]).toHaveTextContent(`Delete practice set ${longName}?`);
    expect(section).toContainElement(confirmations()[0] ?? null);
    expectFitsPhone();

    // Every field and button does its work when it is tapped.
    await tap(button("Cancel"));
    await waitFor(() => {
      expect(confirmations()).toEqual([]);
    });
    await tap(controlOf(longName, "Delete"));
    await tap(await screen.findByRole("button", { name: "Yes, delete" }));
    await untilSets(["Morning"]);
    await tap(nameField());
    expect(nameField()).toHaveFocus();
    await user.keyboard("Tapped");
    await tap(numberField());
    expect(numberField()).toHaveFocus();
    await user.keyboard("4");
    expect(numberField().value).toBe("4");
    for (const shortcut of ["30", "20", "10"]) {
      await tap(button(shortcut));
      expect(numberField().value).toBe(shortcut);
    }
    await tap(button("Create set"));
    await untilSets(["Tapped", "Morning"]);
    expect(server.creates).toEqual([{ wordCount: 10, name: "Tapped" }]);
    await tap(controlOf("Tapped", "Practise"));
    expect(await screen.findByText("1 of 4")).toBeInTheDocument();
    expect(address()).toBe(PRACTICE_PAGE);
  });
});
