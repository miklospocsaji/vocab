import { act, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";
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

const T1 = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "English reading",
  foreignLanguage: "en",
  ownLanguage: "hu",
  createdAt: "2026-01-01T10:00:00.000Z",
};

const detail = (books: number, words: number, lookups: number, name = T1.name) => ({
  trajectory: { ...T1, name },
  bookCount: books,
  wordCount: words,
  lookupCount: lookups,
  books:
    books === 0
      ? []
      : [
          { id: "b1", title: "Project Hail Mary", wordCount: 271 },
          { id: "b2", title: "Another Book", wordCount: 100 },
        ],
});

const wordPage = {
  words: [
    {
      id: "en:untenable",
      word: "untenable",
      stem: "untenable",
      lookupCount: 1,
      lastLookedUpAt: 1614900000000,
      lastBookTitle: "Project Hail Mary",
      otherBookCount: 0,
      translated: false,
    },
  ],
  total: 640,
  translatedCount: 0,
  page: 1,
};

const EVENING = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Evening",
  wordCount: 10,
  createdAt: Date.UTC(2026, 0, 2, 12, 0, 0),
  unfinishedSessionId: null,
};

function makeClient() {
  return {
    getUser: vi.fn(() => Promise.resolve({ access_token: "tok-1", expired: false })),
    signinRedirect: vi.fn(() => Promise.resolve()),
    signinCallback: vi.fn(() => Promise.resolve(undefined)),
    signinSilent: vi.fn(() => Promise.resolve(null)),
    signoutRedirect: vi.fn(() => Promise.resolve()),
    removeUser: vi.fn(() => Promise.resolve()),
    events: { addSilentRenewError: vi.fn(() => () => undefined) },
  };
}

const json = (body: unknown, status: number) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

const PRACTICE_SETS = { sets: [EVENING], translatedWordCount: 12 };
/** What a trajectory without words answers. */
const NO_PRACTICE_SETS = { sets: [], translatedWordCount: 0 };

function routedFetch(opts: {
  detail: () => Promise<Response>;
  upload?: () => Promise<Response>;
  practiceSets?: typeof NO_PRACTICE_SETS;
  words?: typeof wordPage;
}) {
  const fetch = vi.fn<typeof globalThis.fetch>((input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(url, "http://localhost").pathname;
    if (path.endsWith("/config.json")) return json(CONFIG, 200);
    if (path.endsWith("/me")) return json({ userId: "u", email: "a@b.co" }, 200);
    if (path.endsWith("/uploads") && init?.method === "POST") {
      return (opts.upload ?? (() => json({ booksAdded: 0, wordsAdded: 0, lookupsAdded: 0, lookupsSkipped: 0 }, 200)))();
    }
    if (path.endsWith("/words")) return json(opts.words ?? wordPage, 200);
    if (path.endsWith("/translation-run")) return json({ run: null }, 200);
    if (path.endsWith("/practice-sets")) return json(opts.practiceSets ?? PRACTICE_SETS, 200);
    if (path === `/trajectories/${T1.id}`) return opts.detail();
    if (path.endsWith("/trajectories")) return json({ trajectories: [T1] }, 200);
    return json({ status: "ok", database: "ok", commit: "abc" }, 200);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

/** Shows the router's current address, which a `MemoryRouter` keeps to itself. */
function Address(): ReactNode {
  return <span data-testid="address">{useLocation().pathname}</span>;
}

/** Opens the app at this address; returns what closes it. */
function renderAt(entry: string): () => void {
  const { unmount } = render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider createClient={(() => makeClient() as unknown as AuthClient) satisfies CreateAuthClient}>
        <App />
      </AuthProvider>
      <Address />
    </MemoryRouter>,
  );
  return unmount;
}

const page = `/trajectories/${T1.id}`;
/** The addresses of the trajectory's Practice, Words and Upload pages. */
const PAGES = [page, `${page}/words`, `${page}/upload`];
const TOTALS = "4 books, 640 words, 733 lookups";
const NO_WORDS = "No words yet. Upload a Kindle vocab.db first.";

/** Waits for what only the page at this address has. */
async function untilContentOf(address: string): Promise<void> {
  if (address.endsWith("/words")) await screen.findByRole("table");
  else if (address.endsWith("/upload")) await screen.findByLabelText("Kindle vocab.db");
  else await screen.findByText("Evening");
}

/** Gives something that should not be there the time to load. */
const settle = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Trajectory page shell", () => {
  it("Scenario: Trajectory name links to its page", async () => {
    routedFetch({ detail: () => json(detail(4, 640, 733), 200) });
    renderAt("/");
    const link = await screen.findByRole("link", { name: T1.name });
    expect(link).toHaveAttribute("href", page);
    await userEvent.click(link);
    expect(await screen.findByText(TOTALS)).toBeInTheDocument();
    expect(screen.getByTestId("address").textContent).toBe(page);
    expect(screen.getByRole("heading", { level: 1, name: T1.name })).toBeInTheDocument();
    // The practice sets are what makes it the Practice page.
    expect(await screen.findByText("Evening")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create set" })).toBeInTheDocument();
  });

  it("Scenario: Page shows name, languages and totals", async () => {
    routedFetch({ detail: () => json(detail(4, 640, 733, "Evening reading"), 200) });
    for (const address of PAGES) {
      const close = renderAt(address);
      expect(await screen.findByText(TOTALS), address).toBeInTheDocument();
      await untilContentOf(address);
      expect(screen.getByText(TOTALS), address).toBeInTheDocument();
      expect(screen.getByRole("heading", { level: 1 }).textContent, address).toBe("Evening reading");
      expect(screen.getByText("English → Hungarian"), address).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "All trajectories" }), address).toHaveAttribute("href", "/");
      expect(document.body.textContent, address).not.toContain("<<<");
      close();
    }
  });

  it("Scenario: Each page holds only its own content", async () => {
    const words = { ...wordPage, words: wordPage.words.map((w) => ({ ...w, translated: true })), translatedCount: 12 };
    routedFetch({ detail: () => json(detail(4, 640, 733), 200), words });
    const button = (name: string) => () => screen.queryByRole("button", { name });
    const content: Record<string, Record<string, () => HTMLElement | null>> = {
      [page]: {
        "the set": () => screen.queryByText("Evening"),
        '"Practise"': button("Practise"),
        'the "New set" heading': () => screen.queryByRole("heading", { name: "New set" }),
        "the number of words": () => screen.queryByLabelText("Number of words"),
        '"Create set"': button("Create set"),
      },
      [`${page}/words`]: {
        "the book filter": () => screen.queryByRole("combobox", { name: "Book" }),
        "the sort": () => screen.queryByRole("combobox", { name: "Sort" }),
        '"Translate missing"': button("Translate missing"),
        '"Translate all"': button("Translate all"),
        '"Translate selected"': button("Translate selected"),
        "the word table": () => screen.queryByRole("table"),
        "a word": button("untenable"),
      },
      [`${page}/upload`]: {
        "the file field": () => screen.queryByLabelText("Kindle vocab.db"),
        '"Upload"': button("Upload"),
      },
    };
    for (const address of PAGES) {
      const close = renderAt(address);
      await untilContentOf(address);
      // The API answers for all three pages, so only the page itself keeps the others' content out.
      await settle();
      for (const [owner, parts] of Object.entries(content)) {
        for (const [part, find] of Object.entries(parts)) {
          expect(find() !== null, `${part} at ${address}`).toBe(owner === address);
        }
      }
      close();
    }
  });

  it("Scenario: Languages are left out when the name already is those", async () => {
    routedFetch({ detail: () => json(detail(4, 640, 733, "English → Hungarian"), 200) });
    for (const address of PAGES) {
      const close = renderAt(address);
      expect(await screen.findByText(TOTALS), address).toBeInTheDocument();
      await untilContentOf(address);
      expect(screen.getByRole("heading", { level: 1 }).textContent, address).toBe("English → Hungarian");
      expect(screen.getByRole("main").textContent.split("English → Hungarian"), address).toHaveLength(2);
      close();
    }
  });

  it("Scenario: Back link returns to the list", async () => {
    routedFetch({ detail: () => json(detail(4, 640, 733), 200) });
    for (const address of PAGES) {
      const close = renderAt(address);
      await screen.findByText(TOTALS);
      await userEvent.click(screen.getByRole("link", { name: "All trajectories" }));
      expect(await screen.findByRole("heading", { name: "Trajectories" }), address).toBeInTheDocument();
      expect(await screen.findByRole("link", { name: T1.name }), address).toBeInTheDocument();
      expect(screen.getByTestId("address").textContent, address).toBe("/");
      expect(screen.queryByText(TOTALS), address).not.toBeInTheDocument();
      close();
    }
  });

  it("Scenario: Page without words shows the empty message", async () => {
    routedFetch({ detail: () => json(detail(0, 0, 0), 200), practiceSets: NO_PRACTICE_SETS });
    for (const address of [page, `${page}/words`]) {
      const close = renderAt(address);
      expect(await screen.findByText(NO_WORDS), address).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Upload words" }), address).toHaveClass("btn", "main");
      // The API here would answer with words, so only the page keeps the table out.
      await settle();
      expect(screen.getByText(NO_WORDS), address).toBeInTheDocument();
      expect(screen.queryByRole("table"), address).not.toBeInTheDocument();
      expect(screen.queryByRole("combobox"), address).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Translate/ }), address).not.toBeInTheDocument();
      // Without words, Words is not the place to go to.
      expect(screen.queryByRole("link", { name: "Go to words" }), address).not.toBeInTheDocument();
      close();
    }
  });

  it("Scenario: Page without words shows the empty message (not while the totals are read again)", async () => {
    for (const tab of ["Practice", "Words"]) {
      // The first answer has no words; the one after the upload waits.
      let answer: (response: Response) => void = () => undefined;
      const held = new Promise<Response>((resolve) => {
        answer = resolve;
      });
      const answers = [json(detail(0, 0, 0), 200), held];
      routedFetch({
        detail: () => answers.shift() ?? Promise.reject(new Error("The details were read a third time")),
        upload: () => json({ booksAdded: 4, wordsAdded: 640, lookupsAdded: 733, lookupsSkipped: 0 }, 200),
        practiceSets: NO_PRACTICE_SETS,
      });
      const close = renderAt(`${page}/upload`);
      await userEvent.upload(await screen.findByLabelText("Kindle vocab.db"), new File(["x"], "vocab.db"));
      await userEvent.click(screen.getByRole("button", { name: "Upload" }));
      await screen.findByText("Added 4 books, 640 words and 733 lookups.");
      await waitFor(() => {
        expect(answers).toEqual([]);
      });

      await userEvent.click(within(screen.getByRole("navigation", { name: "Trajectory" })).getByRole("link", { name: tab }));
      await settle();
      expect(screen.queryByLabelText("Kindle vocab.db"), tab).not.toBeInTheDocument();
      expect(screen.queryByText(NO_WORDS), tab).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Upload words" }), tab).not.toBeInTheDocument();

      answer(await json(detail(4, 640, 733), 200));
      expect(await screen.findByText(TOTALS), tab).toBeInTheDocument();
      if (tab === "Words") expect(await screen.findByRole("table")).toBeInTheDocument();
      else expect(await screen.findByRole("link", { name: "Go to words" })).toBeInTheDocument();
      expect(screen.queryByText(NO_WORDS), tab).not.toBeInTheDocument();
      close();
    }
  });

  it("Scenario: Upload words opens the Upload page", async () => {
    routedFetch({ detail: () => json(detail(0, 0, 0), 200), practiceSets: NO_PRACTICE_SETS });
    for (const address of [page, `${page}/words`]) {
      const close = renderAt(address);
      await userEvent.click(await screen.findByRole("link", { name: "Upload words" }));
      expect(await screen.findByLabelText("Kindle vocab.db"), address).toBeInTheDocument();
      expect(screen.getByTestId("address").textContent, address).toBe(`${page}/upload`);
      expect(screen.queryByText(NO_WORDS), address).not.toBeInTheDocument();
      close();
    }
  });

  it("Scenario: Old address with a book opens Practice", async () => {
    /** Opens Practice, checks that it is there without the table, and returns its text. */
    const practiceAt = async (address: string): Promise<string> => {
      const fetch = routedFetch({ detail: () => json(detail(4, 640, 733), 200) });
      const close = renderAt(address);
      expect(await screen.findByText("4 books, 640 words, 733 lookups")).toBeInTheDocument();
      expect(await screen.findByText("Evening")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Create set" })).toBeInTheDocument();
      await settle();
      expect(screen.queryByRole("table")).not.toBeInTheDocument();
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Translate all" })).not.toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      const requested = fetch.mock.calls.map(([input]) => (input instanceof Request ? input.url : String(input)));
      expect(requested.filter((url) => url.includes("/words"))).toEqual([]);
      const text = screen.getByRole("main").textContent;
      close();
      return text;
    };
    const old = await practiceAt(`${page}?book=b1&sort=az&page=2`);
    expect(old).toBe(await practiceAt(page));
  });

  it("Scenario: Unknown trajectory page shows not found", async () => {
    routedFetch({ detail: () => json({ message: "Trajectory not found" }, 404) });
    for (const address of PAGES) {
      const close = renderAt(address);
      expect(await screen.findByText("Trajectory not found"), address).toBeInTheDocument();
      // The API here would answer with sets and words, so only the page keeps them out.
      await settle();
      expect(screen.getByText("Trajectory not found"), address).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "All trajectories" }), address).toHaveAttribute("href", "/");
      expect(screen.queryByRole("navigation", { name: "Trajectory" }), address).not.toBeInTheDocument();
      for (const tab of ["Practice", "Words", "Upload"]) {
        expect(screen.queryByRole("link", { name: tab }), address).not.toBeInTheDocument();
      }
      expect(screen.queryByText(/books, .* words/), address).not.toBeInTheDocument();
      expect(screen.queryByText("Evening"), address).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Create set" }), address).not.toBeInTheDocument();
      expect(screen.queryByRole("table"), address).not.toBeInTheDocument();
      expect(screen.queryByLabelText("Kindle vocab.db"), address).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Upload" }), address).not.toBeInTheDocument();
      close();
    }
  });
});

describe("Trajectory page upload", () => {
  it("Scenario: Trajectory page has the upload controls", async () => {
    routedFetch({ detail: () => json(detail(4, 640, 733), 200) });
    const close = renderAt(`${page}/upload`);
    const field = await screen.findByLabelText("Kindle vocab.db");
    expect(field).toHaveAttribute("type", "file");
    expect(screen.getByRole("button", { name: "Upload" })).toBeDisabled();
    await userEvent.upload(field, new File(["x"], "vocab.db"));
    expect(screen.getByRole("button", { name: "Upload" })).toBeEnabled();
    close();

    // The other pages have none, also once their own content is there.
    for (const address of [page, `${page}/words`, "/"]) {
      const closeOther = renderAt(address);
      if (address === "/") await screen.findByRole("link", { name: T1.name });
      else await untilContentOf(address);
      expect(screen.queryByLabelText("Kindle vocab.db"), address).not.toBeInTheDocument();
      expect(document.querySelector('input[type="file"]'), address).toBeNull();
      closeOther();
    }
  });

  it("Scenario: Upload on the page shows the same messages", async () => {
    let resolve: (r: Response) => void = () => undefined;
    routedFetch({
      detail: () => json(detail(4, 640, 733), 200),
      upload: () =>
        new Promise<Response>((res) => {
          resolve = res;
        }),
    });
    renderAt(`${page}/upload`);
    await userEvent.upload(await screen.findByLabelText("Kindle vocab.db"), new File(["x"], "vocab.db"));
    await userEvent.click(screen.getByRole("button", { name: "Upload" }));
    await waitFor(() => {
      expect(screen.getByText("Uploading…")).toBeInTheDocument();
    });
    expect(screen.queryByText("Nothing new in this file.")).not.toBeInTheDocument();
    resolve(new Response(JSON.stringify({ booksAdded: 0, wordsAdded: 0, lookupsAdded: 0, lookupsSkipped: 0 }), { status: 200 }));
    expect(await screen.findByText("Nothing new in this file.")).toBeInTheDocument();
    expect(screen.queryByText("Uploading…")).not.toBeInTheDocument();
  });
});
