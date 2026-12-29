import { act, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UPLOAD_MAX_BYTES } from "@vocab/contracts";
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

interface Server {
  books: number;
  words: number;
  lookups: number;
}
interface UploadStep {
  status: number;
  body: unknown;
  apply?: (s: Server) => void;
}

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

const urlOf = (input: Parameters<typeof globalThis.fetch>[0]): string =>
  typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

const entry = (word: string, lookupCount: number) => ({
  id: `en:${word}`,
  word,
  stem: word,
  lookupCount,
  lastLookedUpAt: Date.UTC(2021, 2, 3, 12, 0, 0),
  lastBookTitle: "Project Hail Mary",
  otherBookCount: 0,
  translated: false,
});

function server(start: Server, steps: UploadStep[]) {
  const s = { ...start };
  const queue = [...steps];
  const fetch = vi.fn<typeof globalThis.fetch>((input, init) => {
    const url = new URL(urlOf(input));
    const path = url.pathname;
    if (path.endsWith("/config.json")) return json(CONFIG, 200);
    if (path.endsWith("/me")) return json({ userId: "u", email: "a@b.co" }, 200);
    if (path.endsWith("/uploads") && init?.method === "POST") {
      const step = queue.shift();
      if (step === undefined) return json({ message: "unexpected upload" }, 500);
      step.apply?.(s);
      return json(step.body, step.status);
    }
    if (path.endsWith("/words")) {
      const page = Number(url.searchParams.get("page") ?? "1");
      const rows = [];
      // The first word has every lookup that the other words do not need.
      for (let i = 0; i < 25; i++) {
        rows.push(entry(`w${String(s.words)}-p${String(page)}-${String(i)}`, i === 0 ? s.lookups - s.words + 1 : 1));
      }
      return json({ words: s.words === 0 ? [] : rows, total: s.words, translatedCount: 0, page }, 200);
    }
    if (path === `/trajectories/${T1.id}`) {
      return json(
        {
          trajectory: T1,
          bookCount: s.books,
          wordCount: s.words,
          lookupCount: s.lookups,
          books: [{ id: "b1", title: "Project Hail Mary", wordCount: Math.min(s.words, 271) }],
        },
        200,
      );
    }
    if (path.endsWith("/trajectories")) return json({ trajectories: [T1] }, 200);
    return json({ status: "ok", database: "ok", commit: "abc" }, 200);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function Probe() {
  const location = useLocation();
  return <output data-testid="search">{location.search}</output>;
}

function renderPage(search = "") {
  render(
    <MemoryRouter initialEntries={[`/trajectories/${T1.id}${search}`]}>
      <Probe />
      <AuthProvider createClient={(() => makeClient() as unknown as AuthClient) satisfies CreateAuthClient}>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

async function upload(file = new File(["x"], "vocab.db")): Promise<void> {
  const input = await screen.findByLabelText("Kindle vocab.db");
  await userEvent.upload(input, file);
  await userEvent.click(screen.getByRole("button", { name: "Upload" }));
}

/** What an upload that adds nothing has to leave as it was: the address, totals, book filter, sort, table and page. */
const shown = () => ({
  search: screen.getByTestId("search").textContent,
  totals: screen.getByText(/^\d+ books, \d+ words, \d+ lookups$/).textContent,
  book: screen.getByLabelText<HTMLSelectElement>("Book").value,
  books: screen.getByLabelText("Book").textContent,
  sort: screen.getByLabelText<HTMLSelectElement>("Sort").value,
  table: screen.getByRole("table").textContent,
  page: screen.getByText(/^Page \d+ of \d+$/).textContent,
});

/** Gives a refresh that should not happen the time to happen. */
const settle = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

const added = (booksAdded: number, wordsAdded: number, lookupsAdded: number) => ({
  booksAdded,
  wordsAdded,
  lookupsAdded,
  lookupsSkipped: 0,
});

const nonUploadCalls = (fetch: ReturnType<typeof server>): number =>
  fetch.mock.calls.filter(([i]) => !urlOf(i).endsWith("/uploads")).length;

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Trajectory page upload refresh", () => {
  it("Scenario: First upload fills an empty page", async () => {
    server({ books: 0, words: 0, lookups: 0 }, [
      {
        status: 200,
        body: added(4, 492, 550),
        apply: (s) => {
          s.books = 4;
          s.words = 492;
          s.lookups = 550;
        },
      },
    ]);
    renderPage();
    expect(await screen.findByText("No words yet. Upload a Kindle vocab.db first.")).toBeInTheDocument();
    await upload();
    expect(await screen.findByText("4 books, 492 words, 550 lookups")).toBeInTheDocument();
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.queryByText("No words yet. Upload a Kindle vocab.db first.")).not.toBeInTheDocument();
    expect(screen.getByText("Added 4 books, 492 words and 550 lookups.")).toBeInTheDocument();
  });

  it("Scenario: Later upload updates the totals", async () => {
    server({ books: 4, words: 492, lookups: 550 }, [
      {
        status: 200,
        body: added(0, 148, 183),
        apply: (s) => {
          s.words = 640;
          s.lookups = 733;
        },
      },
    ]);
    renderPage();
    expect(await screen.findByText("4 books, 492 words, 550 lookups")).toBeInTheDocument();
    await upload();
    expect(await screen.findByText("4 books, 640 words, 733 lookups")).toBeInTheDocument();
  });

  it("Scenario: Upload keeps book and sort and returns to page 1", async () => {
    const fetch = server({ books: 4, words: 640, lookups: 733 }, [
      {
        status: 200,
        body: added(0, 60, 60),
        apply: (s) => {
          s.words = 700;
          s.lookups = 793;
        },
      },
    ]);
    renderPage("?book=b1&sort=az&page=2");
    await screen.findByText("Page 2 of 26");
    await upload();
    expect(await screen.findByText("Page 1 of 28")).toBeInTheDocument();
    expect(screen.getByTestId("search").textContent).toContain("book=b1");
    expect(screen.getByTestId("search").textContent).toContain("sort=az");
    expect(screen.getByTestId("search").textContent).not.toContain("page=");
    const last = fetch.mock.calls.map(([i]) => urlOf(i)).filter((u) => u.includes("/words")).pop() ?? "";
    expect(last).toContain("book=b1");
    expect(last).toContain("sort=az");
    expect(last).not.toContain("page=2");
    expect(screen.getByRole("button", { name: "w700-p1-0" })).toBeInTheDocument();
    expect(await screen.findByRole("option", { name: "All books (700 words)" })).toBeInTheDocument();
    expect(screen.getByLabelText("Book")).toHaveValue("b1");
    expect(screen.getByLabelText("Sort")).toHaveValue("az");
    expect(screen.getByText("Added 0 books, 60 words and 60 lookups.")).toBeInTheDocument();
  });

  it("Scenario: Upload that adds only lookups refreshes the page", async () => {
    const fetch = server({ books: 4, words: 640, lookups: 733 }, [
      {
        status: 200,
        body: added(0, 0, 1),
        apply: (s) => {
          s.lookups = 734;
        },
      },
    ]);
    renderPage("?book=b1&sort=lookups&page=2");
    await screen.findByText("Page 2 of 26");
    await upload();
    expect(await screen.findByText("4 books, 640 words, 734 lookups")).toBeInTheDocument();
    expect(await screen.findByText("Page 1 of 26")).toBeInTheDocument();
    expect(screen.getByTestId("search").textContent).toContain("book=b1");
    expect(screen.getByTestId("search").textContent).toContain("sort=lookups");
    expect(screen.getByTestId("search").textContent).not.toContain("page=");
    const last = fetch.mock.calls.map(([i]) => urlOf(i)).filter((u) => u.includes("/words")).pop() ?? "";
    expect(last).toContain("book=b1");
    expect(last).toContain("sort=lookups");
    expect(last).not.toContain("page=2");
    // The first word's lookups were 94 before the upload.
    expect(await screen.findByRole("cell", { name: "95" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "w640-p1-0" })).toBeInTheDocument();
    expect(screen.getByLabelText("Book")).toHaveValue("b1");
    expect(screen.getByLabelText("Sort")).toHaveValue("lookups");
    expect(screen.getByText("Added 0 books, 0 words and 1 lookups.")).toBeInTheDocument();
  });

  it("Scenario: Upload that adds nothing leaves the table unchanged", async () => {
    const fetch = server({ books: 4, words: 640, lookups: 733 }, [
      {
        status: 200,
        body: added(0, 10, 10),
        apply: (s) => {
          s.words = 650;
          s.lookups = 743;
        },
      },
      { status: 200, body: added(0, 0, 0) },
    ]);
    renderPage();
    await screen.findByText("4 books, 640 words, 733 lookups");
    // A first upload that adds something refreshes the page; then the user moves to page 2.
    await upload();
    await screen.findByText("4 books, 650 words, 743 lookups");
    await userEvent.click(await screen.findByRole("button", { name: "Next" }));
    await screen.findByText("Page 2 of 26");
    const before = shown();
    expect(before.search).toContain("page=2");
    const calls = nonUploadCalls(fetch);
    await upload();
    expect(await screen.findByText("Nothing new in this file.")).toBeInTheDocument();
    await settle();
    expect(shown()).toEqual(before);
    expect(nonUploadCalls(fetch)).toBe(calls);
  });

  /** Uploads on page 2 of a book, and expects this error and an otherwise unchanged page; returns the uploads sent. */
  async function expectRefused(steps: UploadStep[], message: string, file?: File): Promise<number> {
    const fetch = server({ books: 4, words: 640, lookups: 733 }, steps);
    renderPage("?book=b1&sort=az&page=2");
    await screen.findByText("Page 2 of 26");
    // The page's own requests are all sent before they are counted.
    await settle();
    const before = shown();
    expect(before).toMatchObject({ totals: "4 books, 640 words, 733 lookups", book: "b1", sort: "az" });
    const calls = nonUploadCalls(fetch);
    await upload(file);
    expect(await screen.findByText(message)).toBeInTheDocument();
    await settle();
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(shown()).toEqual(before);
    expect(nonUploadCalls(fetch)).toBe(calls);
    return fetch.mock.calls.length - calls;
  }

  it("Scenario: Refused upload leaves the table unchanged (API)", async () => {
    const message = "That is not a Kindle vocab.db";
    expect(await expectRefused([{ status: 400, body: { message } }], message)).toBe(1);
  });

  it("Scenario: Refused upload leaves the table unchanged (browser)", async () => {
    const file = new File(["x"], "vocab.db");
    Object.defineProperty(file, "size", { value: UPLOAD_MAX_BYTES + 1 });
    expect(await expectRefused([], "The file is larger than 4 MB", file)).toBe(0);
  });

  it("Scenario: Refused upload leaves the table unchanged (no usable answer)", async () => {
    expect(await expectRefused([{ status: 502, body: { oops: true } }], "The upload failed. Please try again.")).toBe(1);
  });
});
