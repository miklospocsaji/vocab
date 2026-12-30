import { act, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UPLOAD_MAX_BYTES } from "@vocab/contracts";
import { App } from "../src/App.tsx";
import { AuthProvider } from "../src/AuthProvider.tsx";
import type { AuthClient, CreateAuthClient } from "../src/auth.ts";
import { ProbeLinks } from "./words-address.tsx";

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
  /** The answer waits for this. */
  held?: Promise<void>;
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
      return (step.held ?? Promise.resolve()).then(() => json(step.body, step.status));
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
  return (
    <>
      <output data-testid="path">{location.pathname}</output>
      <output data-testid="search">{location.search}</output>
    </>
  );
}

/** Opens the Upload page. `wordsSearch` is the query with which `goToWords` opens Words. */
function renderPage({ wordsSearch = "" } = {}) {
  render(
    <MemoryRouter initialEntries={[`/trajectories/${T1.id}/upload`]}>
      <Probe />
      <ProbeLinks id={T1.id} wordsSearch={wordsSearch} />
      <AuthProvider createClient={(() => makeClient() as unknown as AuthClient) satisfies CreateAuthClient}>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

/** Goes to Words, waits for its table to be on this page, and lets every request be sent. */
async function goToWords(pageText: string): Promise<void> {
  await userEvent.click(screen.getByRole("link", { name: "probe-words" }));
  expect(await screen.findByText(pageText)).toBeInTheDocument();
  await settle();
}

const SEE_THE_WORDS = { name: "See the words" };

/** Follows "See the words", waits for the table to be on this page, and lets every request be sent. */
async function seeTheWords(pageText: string): Promise<void> {
  await userEvent.click(screen.getByRole("link", SEE_THE_WORDS));
  expect(await screen.findByText(pageText)).toBeInTheDocument();
  await settle();
  expect(screen.getByTestId("path").textContent).toBe(`/trajectories/${T1.id}/words`);
}

/** Goes back to the Upload page, waits for these totals, and lets every request be sent. */
async function goToUpload(totals: string): Promise<void> {
  await userEvent.click(screen.getByRole("link", { name: "probe-upload" }));
  expect(await screen.findByText(totals)).toBeInTheDocument();
  await settle();
}

async function upload(file = new File(["x"], "vocab.db")): Promise<void> {
  const input = await screen.findByLabelText("Kindle vocab.db");
  await userEvent.upload(input, file);
  await userEvent.click(screen.getByRole("button", { name: "Upload" }));
}

/** What an upload that adds nothing has to leave as it was on Words: the totals, book filter, sort, table and page. */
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
    expect(await screen.findByText("0 books, 0 words, 0 lookups")).toBeInTheDocument();
    expect(screen.queryByRole("link", SEE_THE_WORDS)).not.toBeInTheDocument();
    await upload();
    expect(await screen.findByText("4 books, 492 words, 550 lookups")).toBeInTheDocument();
    expect(screen.queryByText("0 books, 0 words, 0 lookups")).not.toBeInTheDocument();
    // The totals are read after the result is there, and do not take it away.
    expect(screen.getByText("Added 4 books, 492 words and 550 lookups.")).toBeInTheDocument();
    expect(screen.getByRole("link", SEE_THE_WORDS)).toBeInTheDocument();
    await seeTheWords("Page 1 of 20");
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.queryByText("No words yet. Upload a Kindle vocab.db first.")).not.toBeInTheDocument();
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
    const heading = screen.getByRole("heading", { level: 1, name: T1.name });
    await upload();
    expect(await screen.findByText("4 books, 640 words, 733 lookups")).toBeInTheDocument();
    expect(screen.queryByText("4 books, 492 words, 550 lookups")).not.toBeInTheDocument();
    // Reading the totals again neither takes the result away nor loads the page anew.
    expect(screen.getByText("Added 0 books, 148 words and 183 lookups.")).toBeInTheDocument();
    expect(heading).toBeInTheDocument();
  });

  it("Scenario: See the words opens Words with the new data", async () => {
    const fetch = server({ books: 4, words: 640, lookups: 733 }, [
      {
        status: 200,
        body: added(0, 10, 12),
        apply: (s) => {
          s.words = 650;
          s.lookups = 745;
        },
      },
    ]);
    renderPage({ wordsSearch: "?book=b1&sort=az&page=2" });
    await screen.findByText("4 books, 640 words, 733 lookups");
    await goToWords("Page 2 of 26");
    expect(shown()).toMatchObject({ search: "?book=b1&sort=az&page=2", book: "b1", sort: "az" });
    await goToUpload("4 books, 640 words, 733 lookups");
    await upload();
    await screen.findByText("4 books, 650 words, 745 lookups");

    const header = screen.getByRole("banner");
    await seeTheWords("Page 1 of 26");
    expect(shown()).toMatchObject({ totals: "4 books, 650 words, 745 lookups", book: "", sort: "last" });
    const selected = (label: string) => screen.getByLabelText<HTMLSelectElement>(label).selectedOptions[0]?.textContent;
    expect(selected("Book")).toBe("All books (650 words)");
    expect(selected("Sort")).toBe("Last looked up");
    expect(screen.getByRole("button", { name: "w650-p1-0" })).toBeInTheDocument();
    // The words were asked for without the earlier book, sort and page.
    const asked = fetch.mock.calls.map(([input]) => new URL(urlOf(input), API)).filter((url) => url.pathname.endsWith("/words"));
    const query = asked.at(-1)?.searchParams;
    expect(query?.get("book") ?? null).toBeNull();
    expect(query?.get("sort") ?? "last").toBe("last");
    expect(query?.get("page") ?? "1").toBe("1");
    // The same app is still there: the page was not loaded anew.
    expect(header).toBeInTheDocument();
  });

  it("Scenario: Upload that adds only lookups refreshes the page", async () => {
    server({ books: 4, words: 640, lookups: 733 }, [
      {
        status: 200,
        body: added(0, 0, 1),
        apply: (s) => {
          s.lookups = 734;
        },
      },
    ]);
    renderPage();
    const lookupsOfFirstWord = () =>
      screen.getByRole("button", { name: "w640-p1-0" }).closest("tr")?.querySelectorAll("td")[1]?.textContent;
    await screen.findByText("4 books, 640 words, 733 lookups");
    await goToWords("Page 1 of 26");
    expect(lookupsOfFirstWord()).toBe("94");

    await goToUpload("4 books, 640 words, 733 lookups");
    await upload();
    expect(await screen.findByText("4 books, 640 words, 734 lookups")).toBeInTheDocument();
    expect(screen.getByText("Added 0 books, 0 words and 1 lookups.")).toBeInTheDocument();
    await seeTheWords("Page 1 of 26");
    expect(lookupsOfFirstWord()).toBe("95");
    expect(screen.getByText("4 books, 640 words, 734 lookups")).toBeInTheDocument();
  });

  it("Scenario: Upload that adds nothing leaves the table unchanged", async () => {
    server({ books: 4, words: 640, lookups: 733 }, [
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
    renderPage({ wordsSearch: "?page=2" });
    await screen.findByText("4 books, 640 words, 733 lookups");
    // A first upload that adds something changes the totals; then the user looks at page 2 of the words.
    await upload();
    await screen.findByText("4 books, 650 words, 743 lookups");
    await goToWords("Page 2 of 26");
    const before = shown();
    expect(before.search).toContain("page=2");
    await goToUpload("4 books, 650 words, 743 lookups");
    await upload();
    expect(await screen.findByText("Nothing new in this file.")).toBeInTheDocument();
    await settle();
    expect(screen.getByText("Nothing new in this file.")).toBeInTheDocument();
    expect(screen.getByRole("link", SEE_THE_WORDS)).toHaveAttribute("href", `/trajectories/${T1.id}/words`);
    expect(screen.getByText("4 books, 650 words, 743 lookups")).toBeInTheDocument();
    await goToWords("Page 2 of 26");
    expect(shown()).toEqual(before);
  });

  /** Uploads after a look at page 2 of a book, and expects this error, the same totals and the same words; returns the uploads sent. */
  async function expectRefused(steps: UploadStep[], message: string, file?: File): Promise<number> {
    const fetch = server({ books: 4, words: 640, lookups: 733 }, steps);
    renderPage({ wordsSearch: "?book=b1&sort=az&page=2" });
    const totals = "4 books, 640 words, 733 lookups";
    await screen.findByText(totals);
    await goToWords("Page 2 of 26");
    const before = shown();
    expect(before).toMatchObject({ totals, book: "b1", sort: "az" });
    await goToUpload(totals);
    const calls = nonUploadCalls(fetch);
    await upload(file);
    expect(await screen.findByText(message)).toBeInTheDocument();
    await settle();
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.queryByText("See the words")).not.toBeInTheDocument();
    expect(screen.getByText(totals)).toBeInTheDocument();
    expect(nonUploadCalls(fetch)).toBe(calls);
    const uploads = fetch.mock.calls.length - calls;
    await goToWords("Page 2 of 26");
    expect(shown()).toEqual(before);
    return uploads;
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

  it("Scenario: Refused upload leaves the table unchanged (after an accepted one)", async () => {
    const message = "That is not a Kindle vocab.db";
    let answer = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server({ books: 4, words: 640, lookups: 733 }, [
      {
        status: 200,
        body: added(0, 10, 10),
        apply: (s) => {
          s.words = 650;
          s.lookups = 743;
        },
      },
      { status: 200, body: added(0, 0, 0), held },
      { status: 400, body: { message } },
    ]);
    renderPage();
    const totals = "4 books, 650 words, 743 lookups";
    const accepted = "Added 0 books, 10 words and 10 lookups.";
    const expectNoResult = (): void => {
      expect(screen.queryByText("See the words")).not.toBeInTheDocument();
      expect(screen.queryByText(accepted)).not.toBeInTheDocument();
      expect(screen.queryByText("Nothing new in this file.")).not.toBeInTheDocument();
    };
    await upload();
    await screen.findByText(totals);
    expect(screen.getByText(accepted)).toBeInTheDocument();
    expect(screen.getByRole("link", SEE_THE_WORDS)).toBeInTheDocument();

    // Sending the same file again takes the result and the link away, until the answer is there.
    await userEvent.click(screen.getByRole("button", { name: "Upload" }));
    expect(await screen.findByText("Uploading…")).toBeInTheDocument();
    expectNoResult();
    answer();
    expect(await screen.findByText("Nothing new in this file.")).toBeInTheDocument();
    expect(screen.getByRole("link", SEE_THE_WORDS)).toBeInTheDocument();

    // So does choosing another file, and its refusal does not bring them back.
    await userEvent.upload(screen.getByLabelText("Kindle vocab.db"), new File(["y"], "other.db"));
    expectNoResult();
    await userEvent.click(screen.getByRole("button", { name: "Upload" }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    await settle();
    expectNoResult();
    expect(screen.getByText(totals)).toBeInTheDocument();
    await goToWords("Page 1 of 26");
    expect(screen.getByRole("button", { name: "w650-p1-0" })).toBeInTheDocument();
  });
});
