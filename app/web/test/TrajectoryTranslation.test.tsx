import { render, screen, within } from "@testing-library/react";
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
  bookCount: 1,
  wordCount: 1,
  lookupCount: 3,
  books: [{ id: "b1", title: "Project Hail Mary", wordCount: 1 }],
};

const lookup = (id: string, sentence: string, day: number) => ({
  id,
  sentence,
  bookTitle: "Project Hail Mary",
  lookedUpAt: Date.UTC(2021, 2, day),
});
const LOOKUPS = {
  lookups: [lookup("l3", "Third sentence.", 3), lookup("l2", "Second sentence.", 2), lookup("l1", "First sentence.", 1)],
};

const meaning = (n: number, hint: string | null = null) => ({
  partOfSpeech: `pos${String(n)}`,
  translations: [`fordA${String(n)}`, `fordB${String(n)}`],
  hint,
});

function translation(word: string, lemma: string, meanings = [meaning(1), meaning(2, "hinty")]) {
  return {
    wordId: `en:${word}`,
    lemma,
    meanings,
    sentences: [
      { lookupId: "l2", meaning: 2, translation: "szoDva2" },
      { lookupId: "l1", meaning: 1, translation: "szoDva1" },
    ],
    createdAt: 1_700_000_000_000,
  };
}

const json = (body: unknown, status: number) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

function routedFetch(word: string, tr: unknown) {
  const words = {
    words: [
      {
        id: `en:${word}`,
        word,
        stem: word,
        lookupCount: 3,
        lastLookedUpAt: Date.UTC(2021, 2, 3),
        lastBookTitle: "Project Hail Mary",
        otherBookCount: 0,
        translated: true,
      },
    ],
    total: 1,
    translatedCount: 1,
    page: 1,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>((input) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://localhost");
      const path = url.pathname;
      if (path.endsWith("/config.json")) return json(CONFIG, 200);
      if (path.endsWith("/me")) return json({ userId: "u", email: "a@b.co" }, 200);
      if (path.endsWith("/translation")) return json({ translation: tr }, 200);
      if (path.endsWith("/lookups")) return json(LOOKUPS, 200);
      if (path.endsWith("/words")) return json(words, 200);
      if (path === `/trajectories/${T1.id}`) return json(detail, 200);
      return json({ trajectories: [T1] }, 200);
    }),
  );
}

async function open(word: string, tr: unknown) {
  routedFetch(word, tr);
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
  render(
    <MemoryRouter initialEntries={[`/trajectories/${T1.id}/words`]}>
      <AuthProvider createClient={createClient}>
        <App />
        <UntilWordsMoves />
      </AuthProvider>
    </MemoryRouter>,
  );
  await userEvent.click(await screen.findByRole("button", { name: word }));
  await screen.findByText("Second sentence.");
}

const row = (sentence: string): HTMLElement => {
  const li = screen.getByText(sentence).closest("li");
  if (li === null) throw new Error("no row");
  return li;
};

async function expectSentenceMarks(): Promise<void> {
  await screen.findByText(/fordA1/);
  expect(row("Second sentence.").textContent).toMatch(/2\./);
  expect(row("Second sentence.").textContent).toContain("szoDva2");
}

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Trajectory translation display", () => {
  it("Scenario: Different lemma is shown with an arrow", async () => {
    await open("abhors", translation("abhors", "abhor"));
    expect(await screen.findByText(/abhors → abhor/)).toBeInTheDocument();
  });

  it("Scenario: Lemma differing only in case is not shown", async () => {
    await open("Colon", translation("Colon", "colon"));
    await expectSentenceMarks();
    expect(screen.queryByText(/colon\s*→|→\s*colon/i)).not.toBeInTheDocument();
    expect(
      screen.queryAllByText(/^colon$/i).filter((e) => e.tagName !== "BUTTON"),
    ).toHaveLength(0);
  });

  it("Scenario: Same lemma is not repeated", async () => {
    await open("propulsion", translation("propulsion", "propulsion"));
    await expectSentenceMarks();
    expect(screen.queryByText(/propulsion\s*→|→\s*propulsion/)).not.toBeInTheDocument();
    expect(
      screen.queryAllByText(/^propulsion$/).filter((e) => e.tagName !== "BUTTON"),
    ).toHaveLength(0);
  });

  it("Scenario: Meanings are numbered in stored order", async () => {
    await open("propulsion", translation("propulsion", "propulsion"));
    await screen.findByText(/fordA1/);
    const first = screen.getByText(/fordA1/).closest("li");
    const second = screen.getByText(/fordA2/).closest("li");
    expect(first?.textContent).toMatch(/^\s*1\./);
    expect(first?.textContent).toContain("pos1");
    expect(first?.textContent).toContain("fordA1, fordB1");
    expect(first?.textContent).not.toContain("hinty");
    expect(second?.textContent).toMatch(/^\s*2\./);
    expect(second?.textContent).toContain("pos2");
    expect(second?.textContent).toContain("fordA2, fordB2");
    expect(second?.textContent).toContain("hinty");
    expect(first?.compareDocumentPosition(second as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("Scenario: Sentence shows its meaning and word translation", async () => {
    await open("propulsion", translation("propulsion", "propulsion"));
    await expectSentenceMarks();
    expect(row("First sentence.").textContent).toMatch(/1\./);
    expect(row("First sentence.").textContent).toContain("szoDva1");
  });

  it("Scenario: Later sentence shows no meaning", async () => {
    await open("propulsion", translation("propulsion", "propulsion"));
    await expectSentenceMarks();
    const later = row("Third sentence.");
    expect(later.textContent).not.toMatch(/\d\./);
    expect(later.textContent).not.toContain("szoDva");
  });

  it("Scenario: Translation fits a phone", async () => {
    const long = "x".repeat(120);
    const five = [1, 2, 3, 4, 5].map((n) => ({
      partOfSpeech: `pos${String(n)}`,
      translations: [`fordA${String(n)}${long}`],
      hint: long,
    }));
    await open("propulsion", translation("propulsion", "propulsion", five));
    await expectSentenceMarks();
    const main = screen.getByRole("main");
    for (const el of [main, ...Array.from(main.querySelectorAll<HTMLElement>("*"))]) {
      if (el.style.width.endsWith("px")) expect(parseFloat(el.style.width)).toBeLessThanOrEqual(390);
      if (el.style.minWidth.endsWith("px")) expect(parseFloat(el.style.minWidth)).toBeLessThanOrEqual(390);
    }
    const item = within(main).getByText(/fordA5/).closest("li");
    expect(item?.textContent).toMatch(/^\s*5\./);
    const wrapped = [item, ...Array.from(item?.querySelectorAll<HTMLElement>("*") ?? [])].some(
      (e) => e?.style.overflowWrap === "anywhere",
    );
    expect(wrapped).toBe(true);
  });
});
