import {
  AnswerPracticeWordRequest,
  AnswerPracticeWordResponse,
  PracticeSession,
  WordLookupsResponse,
  type PracticeSessionWord,
} from "@vocab/contracts";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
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

type Word = PracticeSessionWord;

/** An unanswered word whose meaning is "<word>-translated". */
const practiceWord = (word: string): Word => ({
  wordId: `en:${word}`,
  word,
  translation: { lemma: word, meanings: [{ partOfSpeech: "noun", translations: [`${word}-translated`], hint: null }] },
  sentence: `A sentence with ${word} there.`,
  answer: null,
});
const WORDS: Word[] = [practiceWord("thimble"), practiceWord("gossamer")];

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** The API's answer with one lookup in each of these books, newest first; null is a book without a title. */
const lookupsIn = (...titles: (string | null)[]): Response =>
  json(
    WordLookupsResponse.parse({
      lookups: titles.map((bookTitle, i) => ({
        id: `l${String(i)}`,
        sentence: null,
        bookTitle,
        lookedUpAt: STARTED_AT - i * 60_000,
      })),
    }),
  );

/** The answer to a request that comes only when the test gives it. */
function later(): { reply: () => Promise<Response>; give: (response: Response) => void } {
  let give: (response: Response) => void = () => undefined;
  const response = new Promise<Response>((resolve) => {
    give = resolve;
  });
  return {
    reply: () => response,
    give: (r) => {
      give(r);
    },
  };
}

type Server = {
  /** The words whose lookups were asked for, in order, each with the query it was asked with. */
  lookupRequests: string[];
  /** The answers that were sent. */
  answers: AnswerPracticeWordRequest[];
};

/** The API with a session of `WORDS`; `lookups` answers the request for a word's lookups, by the word. */
function serve(lookups: Record<string, () => Promise<Response>>): Server {
  const server: Server = { lookupRequests: [], answers: [] };
  const state = () => {
    const count = (result: string): number => server.answers.filter((a) => a.result === result).length;
    return {
      endedAt: server.answers.length === WORDS.length ? STARTED_AT + 60_000 : null,
      result: {
        words: WORDS.length,
        answered: server.answers.length,
        right: count("right"),
        wrong: count("wrong"),
        dontKnow: count("dont-know"),
        hints: server.answers.filter((a) => a.hintUsed).length,
      },
    };
  };
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>((input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://localhost");
      const path = url.pathname;
      const request = `${init?.method ?? "GET"} ${path}`;
      if (path.endsWith("/config.json")) return Promise.resolve(json(CONFIG));
      if (path.endsWith("/me")) return Promise.resolve(json({ userId: "u", email: "a@b.co" }));
      if (request === `GET ${SESSION_PATH}`) {
        const session = { id: SESSION_ID, setId: SET_ID, startedAt: STARTED_AT, words: WORDS, ...state() };
        return Promise.resolve(json(PracticeSession.parse(session)));
      }
      if (request === `POST ${SESSION_PATH}/answers`) {
        const sent = AnswerPracticeWordRequest.parse(JSON.parse(typeof init?.body === "string" ? init.body : "null"));
        server.answers.push(sent);
        const answer = { ...sent, answeredAt: STARTED_AT + 30_000 };
        return Promise.resolve(json(AnswerPracticeWordResponse.parse({ answer, session: state() })));
      }
      for (const word of ["thimble", "gossamer"]) {
        if (request !== `GET /trajectories/${TRAJECTORY_ID}/words/${encodeURIComponent(`en:${word}`)}/lookups`) continue;
        server.lookupRequests.push(word + url.search);
        return lookups[word]?.() ?? Promise.resolve(lookupsIn());
      }
      return Promise.resolve(json({ message: `Unexpected request ${request}` }, 500));
    }),
  );
  return server;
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

const press = async (name: string): Promise<void> => {
  await userEvent.click(await screen.findByRole("button", { name }));
};

/** Waits for a word that is asked. */
const expectAsked = async (word: string): Promise<void> => {
  expect(await screen.findByRole("heading", { name: word })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "I know" })).toBeEnabled();
};

const expectMeaning = (word: string): void => {
  expect(within(screen.getByRole("article")).getByText(new RegExp(`${word}-translated`))).toBeInTheDocument();
};

/** Lets every answered request reach the page, before a check that something is not shown. */
const settle = (): Promise<void> =>
  act(async () => {
    for (let round = 0; round < 5; round += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });

const textOf = (el: Element): string => el.textContent.replaceAll(/\s+/g, " ").trim();

/** The text of each innermost element that starts with "In ", as only a line of books does here. */
function bookLines(root: Element): string[] {
  const starts = [...root.querySelectorAll("*")].filter((el) => textOf(el).startsWith("In "));
  return starts.filter((el) => !starts.some((other) => other !== el && el.contains(other))).map(textOf);
}

/** Waits until the card, and nothing else on the page, has just this line of books. */
const expectBooks = async (line: string): Promise<void> => {
  await waitFor(() => {
    expect(bookLines(screen.getByRole("article"))).toEqual([line]);
  });
  expect(bookLines(document.body)).toEqual([line]);
};

const expectNoBooks = (): void => {
  expect(bookLines(document.body)).toEqual([]);
};

/** Shows the answer of a word looked up in these books, newest first; `line` is null for no line at all. */
async function expectLine(titles: (string | null)[], line: string | null, button = "I know"): Promise<void> {
  const server = serve({ thimble: () => Promise.resolve(lookupsIn(...titles)) });
  const { unmount } = openPage();
  await press(button);
  await settle();
  expect(server.lookupRequests).toEqual(["thimble"]);
  expectMeaning("thimble");
  if (line === null) expectNoBooks();
  else await expectBooks(line);
  unmount();
}

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Books on the practice card", () => {
  it("Scenario: Book is named once", async () => {
    const titles = ["Project Hail Mary", "Project Hail Mary", "Project Hail Mary"];
    await expectLine(titles, "In Project Hail Mary", "I know");
    await expectLine(titles, "In Project Hail Mary", "I don't know");
  });

  it("Scenario: Several books are named by their newest lookup", async () => {
    await expectLine(["Dune", "Emma", "Dune", "Ulysses"], "In Dune and Emma and Ulysses");
    // By the lookups' order, not by the alphabet.
    await expectLine(["Ulysses", "Dune", "Ulysses"], "In Ulysses and Dune");
  });

  it("Scenario: Several books are named by their newest lookup (book without a title)", async () => {
    await expectLine([null, "Dune", null, "Emma"], "In Dune and Emma");
    await expectLine([null], null);
  });

  it("Scenario: Book's subtitle is left out", async () => {
    await expectLine(["Broken Money: Why Our Financial System Is Failing Us", "Dune"], "In Broken Money and Dune");
  });

  it("Scenario: Book's subtitle is left out (same title without it)", async () => {
    await expectLine(["Dune: Deluxe Edition", "Emma", "Dune"], "In Dune and Emma");
    // From the first ": " on; a colon inside a title is no subtitle.
    await expectLine(["3:10 to Yuma: Stories: Volume One"], "In 3:10 to Yuma");
  });

  it("Scenario: Books are hidden while the word is asked", async () => {
    const server = serve({ thimble: () => Promise.resolve(lookupsIn("Project Hail Mary")) });
    openPage();
    await expectAsked("thimble");
    await waitFor(() => {
      expect(server.lookupRequests).toEqual(["thimble"]);
    });
    await settle();
    expect(document.body.textContent).not.toContain("Project Hail Mary");
    await press("Show the sentence");
    expect(screen.getByRole("article")).toHaveTextContent("A sentence with thimble there.");
    expect(document.body.textContent).not.toContain("Project Hail Mary");
    expectNoBooks();
    // They were loaded all the while: the answer has them at once.
    await press("I know");
    expect(bookLines(screen.getByRole("article"))).toEqual(["In Project Hail Mary"]);
  });

  it("Scenario: Books that can't be loaded are left out", async () => {
    const failures: (() => Promise<Response>)[] = [
      () => Promise.resolve(json({ message: "The database is away" }, 500)),
      () => Promise.reject(new TypeError("Failed to fetch")),
      () => Promise.resolve(json({ books: "unreadable" })),
    ];
    for (const thimble of failures) {
      const server = serve({ thimble, gossamer: () => Promise.resolve(lookupsIn("Emma")) });
      const { unmount } = openPage();
      await expectAsked("thimble");
      await waitFor(() => {
        expect(server.lookupRequests).toEqual(["thimble"]);
      });
      await press("I know");
      await settle();
      expectMeaning("thimble");
      expectNoBooks();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/database is away|went wrong|failed/i);
      await press("I was right");
      await expectAsked("gossamer");
      expect(server.answers).toEqual([expect.objectContaining({ wordId: "en:thimble", result: "right" })]);
      // The next word's books are not affected.
      await press("I know");
      await expectBooks("In Emma");
      unmount();
    }
  });

  it("Scenario: Slow books don't hold up practising", async () => {
    // The first word's books come after those of the next word, or while the next word has none yet.
    for (const nextIsLoaded of [true, false]) {
      const [first, next] = [later(), later()];
      const server = serve({ thimble: first.reply, gossamer: next.reply });
      const { unmount } = openPage();
      await expectAsked("thimble");
      await press("I know");
      await settle();
      expect(server.lookupRequests).toEqual(["thimble"]);
      expectMeaning("thimble");
      expectNoBooks();
      await press("I was right");
      await expectAsked("gossamer");
      if (nextIsLoaded) next.give(lookupsIn("Emma"));
      await settle();
      expect(server.lookupRequests).toEqual(["thimble", "gossamer"]);

      first.give(lookupsIn("Dune"));
      await settle();
      await expectAsked("gossamer");
      expect(document.body.textContent).not.toContain("Dune");
      expectNoBooks();
      await press("I know");
      await settle();
      expectMeaning("gossamer");
      expect(document.body.textContent).not.toContain("Dune");
      expect(bookLines(document.body)).toEqual(nextIsLoaded ? ["In Emma"] : []);
      unmount();
    }
  });

  it("Scenario: Books that arrive late join the shown answer", async () => {
    for (const { button, next } of [
      { button: "I know", next: "I was right" },
      { button: "I don't know", next: "Next" },
    ]) {
      const books = later();
      serve({ thimble: books.reply });
      const { unmount } = openPage();
      await press(button);
      await settle();
      expectMeaning("thimble");
      expectNoBooks();
      books.give(lookupsIn("Dune", "Emma"));
      await expectBooks("In Dune and Emma");
      // The same answer is still shown, and it can be gone on from.
      expectMeaning("thimble");
      expect(screen.getByRole("button", { name: next })).toBeEnabled();
      unmount();
    }
  });
});
