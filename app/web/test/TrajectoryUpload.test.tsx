import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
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

const entry = (word: string) => ({
  id: `en:${word}`,
  word,
  stem: word,
  lookupCount: 1,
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
      for (let i = 0; i < 25; i++) rows.push(entry(`w${String(s.words)}-p${String(page)}-${String(i)}`));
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

async function upload(): Promise<void> {
  const input = await screen.findByLabelText("Kindle vocab.db");
  await userEvent.upload(input, new File(["x"], "vocab.db"));
  await userEvent.click(screen.getByRole("button", { name: "Upload" }));
}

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
    expect(last).not.toContain("page=2");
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
    const before = nonUploadCalls(fetch);
    await upload();
    expect(await screen.findByText("Nothing new in this file.")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("Page 2 of 26")).toBeInTheDocument();
    });
    expect(screen.getByText("4 books, 650 words, 743 lookups")).toBeInTheDocument();
    expect(screen.getByTestId("search").textContent).toContain("page=2");
    expect(nonUploadCalls(fetch)).toBe(before);
  });

  it("Scenario: Refused upload leaves the table unchanged", async () => {
    const fetch = server({ books: 4, words: 640, lookups: 733 }, [
      {
        status: 200,
        body: added(0, 10, 10),
        apply: (s) => {
          s.words = 650;
          s.lookups = 743;
        },
      },
      { status: 400, body: { message: "That is not a Kindle vocab.db" } },
    ]);
    renderPage();
    await screen.findByText("4 books, 640 words, 733 lookups");
    await upload();
    await screen.findByText("4 books, 650 words, 743 lookups");
    await userEvent.click(await screen.findByRole("button", { name: "Next" }));
    await screen.findByText("Page 2 of 26");
    const before = nonUploadCalls(fetch);
    await upload();
    expect(await screen.findByText("That is not a Kindle vocab.db")).toBeInTheDocument();
    expect(screen.getByText("Page 2 of 26")).toBeInTheDocument();
    expect(screen.getByText("4 books, 650 words, 743 lookups")).toBeInTheDocument();
    expect(screen.getByTestId("search").textContent).toContain("page=2");
    expect(nonUploadCalls(fetch)).toBe(before);
  });
});
