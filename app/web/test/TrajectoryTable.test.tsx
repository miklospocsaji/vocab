import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { AuthProvider } from "../src/AuthProvider.tsx";
import type { AuthClient, CreateAuthClient } from "../src/auth.ts";
import { UntilWordsMoves } from "./words-address.tsx";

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

const detail = {
  trajectory: T1,
  bookCount: 2,
  wordCount: 640,
  lookupCount: 733,
  books: [
    { id: "b1", title: "Project Hail Mary", wordCount: 271 },
    { id: "b2", title: "Another Book", wordCount: 100 },
  ],
};

type Entry = {
  id: string;
  word: string;
  stem: string | null;
  lookupCount: number;
  lastLookedUpAt: number | null;
  lastBookTitle: string | null;
  otherBookCount: number;
  translated: boolean;
};

const entry = (word: string, over: Partial<Entry> = {}): Entry => ({
  id: `en:${word}`,
  word,
  stem: word,
  lookupCount: 1,
  lastLookedUpAt: Date.UTC(2021, 2, 3, 12, 0, 0),
  lastBookTitle: "Project Hail Mary",
  otherBookCount: 0,
  translated: false,
  ...over,
});

function pageOf(n: number): Entry[] {
  const rows: Entry[] = [];
  const count = n === 26 ? 15 : 25;
  for (let i = 0; i < count; i++) rows.push(entry(`p${String(n)}w${String(i)}`));
  if (n === 1) {
    rows[0] = entry("untenable");
    rows[1] = entry("indebted", { lookupCount: 3 });
    rows[2] = entry("accrue");
  }
  return rows;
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

function routedFetch(pages: (page: number) => Entry[], total = 640) {
  const fetch = vi.fn<typeof globalThis.fetch>((input) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const path = url.pathname;
    if (path.endsWith("/config.json")) return json(CONFIG, 200);
    if (path.endsWith("/me")) return json({ userId: "u", email: "a@b.co" }, 200);
    if (path.endsWith("/words")) {
      const p = Number(url.searchParams.get("page") ?? "1");
      return json({ words: pages(p), total, translatedCount: 0, page: p }, 200);
    }
    if (path === `/trajectories/${T1.id}`) return json(detail, 200);
    if (path.endsWith("/trajectories")) return json({ trajectories: [T1] }, 200);
    return json({ status: "ok", database: "ok", commit: "abc" }, 200);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function renderPage() {
  render(
    <MemoryRouter initialEntries={[`/trajectories/${T1.id}/words`]}>
      <AuthProvider createClient={(() => makeClient() as unknown as AuthClient) satisfies CreateAuthClient}>
        <App />
        <UntilWordsMoves />
      </AuthProvider>
    </MemoryRouter>,
  );
}

function dataRows(): HTMLElement[] {
  return within(screen.getByRole("table"))
    .getAllByRole("row")
    .filter((r) => r.querySelector("td") !== null);
}

const originalTz = process.env["TZ"];

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
  process.env["TZ"] = "Europe/Budapest";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  if (originalTz === undefined) delete process.env["TZ"];
  else process.env["TZ"] = originalTz;
});

describe("Trajectory word table", () => {
  it("Scenario: Default table matches the fixture", async () => {
    routedFetch(pageOf);
    renderPage();
    expect(await screen.findByText("Page 1 of 26")).toBeInTheDocument();
    const rows = dataRows();
    expect(rows).toHaveLength(25);
    expect(rows[0]).toHaveTextContent("untenable");
    expect(rows[0]).toHaveTextContent(/untenable.*1/);
    expect(rows[1]).toHaveTextContent("indebted");
    expect(rows[1]).toHaveTextContent(/indebted.*3/);
    expect(rows[2]).toHaveTextContent("accrue");
  });

  it("Scenario: Different stem is shown in parentheses", async () => {
    routedFetch(() => [entry("abhors", { stem: "abhor" })], 1);
    renderPage();
    expect(await screen.findByText("abhors (abhor)")).toBeInTheDocument();
  });

  it("Scenario: Stem differing only in case is not shown", async () => {
    routedFetch(() => [entry("Rocky", { stem: "rocky" })], 1);
    renderPage();
    const cell = await screen.findByText("Rocky");
    expect(cell).toBeInTheDocument();
    expect(screen.getByRole("table")).not.toHaveTextContent("(rocky)");
    expect(screen.getByRole("table")).not.toHaveTextContent("(");
  });

  it("Scenario: Last lookup date is shown as YYYY-MM-DD", async () => {
    routedFetch(() => [entry("abhors", { lastLookedUpAt: Date.UTC(2021, 2, 3, 12, 0, 0) })], 1);
    renderPage();
    expect(await screen.findByText("2021-03-03")).toBeInTheDocument();
  });

  it("Scenario: Last lookup date uses the browser's time zone", async () => {
    routedFetch(() => [entry("abhors", { lastLookedUpAt: Date.parse("2021-03-02T23:30:00Z") })], 1);
    renderPage();
    expect(await screen.findByText("2021-03-03")).toBeInTheDocument();
    expect(screen.queryByText("2021-03-02")).not.toBeInTheDocument();
  });

  it("Scenario: Word from other books shows more", async () => {
    routedFetch(() => [entry("abhors", { lastBookTitle: "Book B", otherBookCount: 1 })], 1);
    renderPage();
    await screen.findByRole("table");
    const row = dataRows()[0] as HTMLElement;
    expect(row).toHaveTextContent(/Book B\s*\+1 more/);
  });

  it("Scenario: Next and Previous move between pages", async () => {
    routedFetch(pageOf);
    renderPage();
    await screen.findByText("Page 1 of 26");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Page 2 of 26")).toBeInTheDocument();
    await waitFor(() => {
      expect(dataRows()[0]).toHaveTextContent("p2w0");
    });
    await userEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(await screen.findByText("Page 1 of 26")).toBeInTheDocument();
    await waitFor(() => {
      expect(dataRows()[0]).toHaveTextContent("untenable");
    });
  });

  it("Scenario: Previous and Next are disabled at the ends", async () => {
    routedFetch(pageOf);
    renderPage();
    await screen.findByText("Page 1 of 26");
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();
    for (let i = 1; i < 26; i++) {
      await userEvent.click(screen.getByRole("button", { name: "Next" }));
      await screen.findByText(`Page ${String(i + 1)} of 26`);
    }
    await waitFor(() => {
      expect(dataRows()).toHaveLength(15);
    });
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous" })).toBeEnabled();
  }, 30000);
});
