import { render, screen, waitFor } from "@testing-library/react";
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

const LONG_TITLE = "A Very Long Book Title That Keeps Going ".repeat(4).trim();

const detail = {
  trajectory: T1,
  bookCount: 2,
  wordCount: 640,
  lookupCount: 733,
  books: [
    { id: "b1", title: "Project Hail Mary", wordCount: 271 },
    { id: "b2", title: LONG_TITLE, wordCount: 100 },
  ],
};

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

const WORDS = {
  words: [entry("propulsion", 6), entry("carapace", 4), entry("indebted", 3)],
  total: 3,
  translatedCount: 0,
  page: 1,
};

type Lookup = { id: string; sentence: string | null; bookTitle: string | null; lookedUpAt: number | null };

const SIX: Lookup[] = [6, 5, 4, 3, 2, 1].map((n) => ({
  id: `l${String(n)}`,
  sentence: `Sentence number ${String(n)} of propulsion.`,
  bookTitle: n > 3 ? "Project Hail Mary" : LONG_TITLE,
  lookedUpAt: Date.UTC(2021, 2, n, 12, 30, 5),
}));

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

function routedFetch(lookups: (url: URL) => unknown) {
  const fetch = vi.fn<typeof globalThis.fetch>((input) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://localhost");
    const path = url.pathname;
    if (path.endsWith("/config.json")) return json(CONFIG, 200);
    if (path.endsWith("/me")) return json({ userId: "u", email: "a@b.co" }, 200);
    if (path.endsWith("/lookups")) return json(lookups(url), 200);
    if (path.endsWith("/words")) return json(WORDS, 200);
    if (path === `/trajectories/${T1.id}`) return json(detail, 200);
    if (path.endsWith("/trajectories")) return json({ trajectories: [T1] }, 200);
    return json({ status: "ok", database: "ok", commit: "abc" }, 200);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function renderPage(search = "") {
  render(
    <MemoryRouter initialEntries={[`/trajectories/${T1.id}/words${search}`]}>
      <AuthProvider createClient={(() => makeClient() as unknown as AuthClient) satisfies CreateAuthClient}>
        <App />
        <UntilWordsMoves />
      </AuthProvider>
    </MemoryRouter>,
  );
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

describe("Trajectory sentences", () => {
  it("Scenario: Opening propulsion shows six sentences", async () => {
    routedFetch(() => ({ lookups: SIX }));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "propulsion" }));
    for (let n = 6; n >= 1; n--) {
      expect(await screen.findByText(new RegExp(`Sentence number ${String(n)} of propulsion`))).toBeInTheDocument();
    }
    const text = document.body.textContent;
    const times = [...text.matchAll(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/g)].map((m) => m[0]);
    expect(times).toHaveLength(6);
    expect(times).toEqual([...times].sort().reverse());
    expect(text.indexOf("Sentence number 6")).toBeLessThan(text.indexOf("Sentence number 1"));
    expect(text).toContain("Project Hail Mary");
  });

  it("Scenario: Sentence time uses the browser's time zone", async () => {
    routedFetch(() => ({
      lookups: [{ id: "l1", sentence: "A sentence.", bookTitle: "Project Hail Mary", lookedUpAt: Date.UTC(2021, 2, 2, 23, 30, 5) }],
    }));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "propulsion" }));
    expect(await screen.findByText(/2021-03-03 00:30:05/)).toBeInTheDocument();
  });

  it("Scenario: Sentences follow the chosen book", async () => {
    const fetch = routedFetch((url) => ({
      lookups: url.searchParams.get("book") === "b1" ? SIX.slice(0, 2) : SIX,
    }));
    renderPage("?book=b1");
    await userEvent.click(await screen.findByRole("button", { name: "propulsion" }));
    await screen.findByText(/Sentence number 6 of propulsion/);
    const call = fetch.mock.calls
      .map(([input]) => new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://localhost"))
      .find((u) => u.pathname.endsWith("/lookups"));
    expect(call?.pathname).toBe(`/trajectories/${T1.id}/words/en%3Apropulsion/lookups`);
    expect(call?.searchParams.get("book")).toBe("b1");
    expect(screen.queryByText(/Sentence number 3 of propulsion/)).not.toBeInTheDocument();
  });

  it("Scenario: Lookup without a sentence says so", async () => {
    routedFetch(() => ({
      lookups: [{ id: "l1", sentence: null, bookTitle: "Project Hail Mary", lookedUpAt: Date.UTC(2021, 2, 3, 12, 0, 0) }],
    }));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "propulsion" }));
    expect(await screen.findByText("No sentence stored")).toBeInTheDocument();
  });

  it("Scenario: Trajectory page fits a phone", async () => {
    routedFetch(() => ({ lookups: SIX }));
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 844);
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "propulsion" }));
    await screen.findByText(/Sentence number 6 of propulsion/);
    for (const el of document.body.querySelectorAll<HTMLElement>("*")) {
      for (const w of [el.style.width, el.style.minWidth]) {
        if (w.endsWith("px")) expect(parseFloat(w)).toBeLessThanOrEqual(390);
      }
      expect(el.getAttribute("width") === null || Number(el.getAttribute("width")) <= 390).toBe(true);
    }
    const titled = screen.getAllByText(new RegExp(LONG_TITLE));
    expect(titled.length).toBeGreaterThan(0);
    for (const el of titled) expect(el.style.overflowWrap).toBe("anywhere");
    const sentence = screen.getByText(/Sentence number 6 of propulsion/);
    expect(sentence.style.overflowWrap).toBe("anywhere");
    // The header above `main` has its own test, "Header fits a phone".
    const controls = [
      ...screen.getByRole("main").querySelectorAll<HTMLElement>("button, select, input"),
    ].filter((c) => !(c instanceof HTMLInputElement && c.type === "file"));
    expect(controls.length).toBeGreaterThan(3);
    for (const el of controls) {
      expect(el).not.toHaveAttribute("hidden");
      let taps = 0;
      el.addEventListener("pointerdown", () => {
        taps += 1;
      });
      el.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      expect(taps).toBe(1);
      await waitFor(() => {
        expect(parseFloat(el.style.minHeight)).toBeGreaterThanOrEqual(44);
      });
    }
  });
});
