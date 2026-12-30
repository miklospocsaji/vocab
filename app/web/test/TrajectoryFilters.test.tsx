import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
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

const entry = (word: string, lookupCount = 1) => ({
  id: `en:${word}`,
  word,
  stem: word,
  lookupCount,
  lastLookedUpAt: Date.UTC(2021, 2, 3, 12, 0, 0),
  lastBookTitle: "Project Hail Mary",
  otherBookCount: 0,
  translated: false,
});

const FIRST: Record<string, [string, number][]> = {
  "|last": [["untenable", 1], ["indebted", 3], ["accrue", 1]],
  "|lookups": [["propulsion", 6], ["carapace", 4], ["indebted", 3]],
  "b1|last": [["tissue", 1], ["thrum", 1], ["maladies", 1]],
};

function wordsFor(book: string | null, sort: string, page: number) {
  const total = book === "b1" ? 271 : 640;
  const count = 25;
  const rows = [];
  for (let i = 0; i < count; i++) rows.push(entry(`${book ?? "all"}-${sort}-p${String(page)}w${String(i)}`));
  const first = page === 1 ? FIRST[`${book ?? ""}|${sort}`] : undefined;
  if (first) first.forEach(([w, n], i) => (rows[i] = entry(w, n)));
  return { words: rows, total, translatedCount: 0, page };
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

function routedFetch() {
  const fetch = vi.fn<typeof globalThis.fetch>((input) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const path = url.pathname;
    if (path.endsWith("/config.json")) return json(CONFIG, 200);
    if (path.endsWith("/me")) return json({ userId: "u", email: "a@b.co" }, 200);
    if (path.endsWith("/words")) {
      const sort = url.searchParams.get("sort") ?? "last";
      const page = Number(url.searchParams.get("page") ?? "1");
      if (!["last", "lookups", "az"].includes(sort) || page > (url.searchParams.get("book") === "b1" ? 11 : 26)) {
        return json({ message: "Page is past the end or sort is unknown" }, 400);
      }
      return json(wordsFor(url.searchParams.get("book"), sort, page), 200);
    }
    if (path === `/trajectories/${T1.id}`) return json(detail, 200);
    if (path.endsWith("/trajectories")) return json({ trajectories: [T1] }, 200);
    return json({ status: "ok", database: "ok", commit: "abc" }, 200);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function Probe() {
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          void navigate(-1);
        }}
      >
        probe-back
      </button>
      <output data-testid="search">{location.search}</output>
    </div>
  );
}

function renderPage(search = "") {
  render(
    <MemoryRouter initialEntries={[`/trajectories/${T1.id}/words${search}`]}>
      <Probe />
      <AuthProvider createClient={(() => makeClient() as unknown as AuthClient) satisfies CreateAuthClient}>
        <App />
        <UntilWordsMoves />
      </AuthProvider>
    </MemoryRouter>,
  );
}

const selectOf = (optionName: string | RegExp): HTMLSelectElement =>
  screen.getByRole("option", { name: optionName }).closest("select") as HTMLSelectElement;

function dataRows(): HTMLElement[] {
  return within(screen.getByRole("table"))
    .getAllByRole("row")
    .filter((r) => r.querySelector("td") !== null);
}

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Trajectory filters and address", () => {
  it("Scenario: API refusal of the table shows its message", async () => {
    routedFetch();
    renderPage("?sort=bogus&page=99");
    expect(await screen.findByText("Page is past the end or sort is unknown")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    // The controls stay, so the user can leave the refused state.
    await userEvent.selectOptions(selectOf("Most lookups"), "Most lookups");
    expect(await screen.findByText("Page 1 of 26")).toBeInTheDocument();
    expect(screen.queryByText("Page is past the end or sort is unknown")).not.toBeInTheDocument();
  });

  it("Scenario: Filter choices show their word counts", async () => {
    routedFetch();
    renderPage();
    await screen.findByText("Page 1 of 26");
    expect(screen.getByRole("option", { name: "All books (640 words)" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Project Hail Mary (271 words)" })).toBeInTheDocument();
  });

  it("Scenario: Choosing a book shows its words", async () => {
    const fetch = routedFetch();
    renderPage();
    await screen.findByText("Page 1 of 26");
    await userEvent.selectOptions(selectOf("All books (640 words)"), "Project Hail Mary (271 words)");
    expect(await screen.findByText("Page 1 of 11")).toBeInTheDocument();
    await waitFor(() => {
      expect(dataRows()[0]).toHaveTextContent("tissue");
    });
    expect(dataRows()[1]).toHaveTextContent("thrum");
    expect(dataRows()[2]).toHaveTextContent("maladies");
    expect(fetch.mock.calls.some(([i]) => urlOf(i).includes("book=b1"))).toBe(true);
  });

  it("Scenario: Choosing a sort reorders the table", async () => {
    routedFetch();
    renderPage();
    await screen.findByText("Page 1 of 26");
    await userEvent.selectOptions(selectOf("Most lookups"), "Most lookups");
    await waitFor(() => {
      expect(dataRows()[0]).toHaveTextContent("propulsion");
    });
    expect(dataRows()[0]).toHaveTextContent(/propulsion.*6/);
    expect(dataRows()[1]).toHaveTextContent(/carapace.*4/);
    expect(dataRows()[2]).toHaveTextContent(/indebted.*3/);
  });

  it("Scenario: Changing filter or sort returns to page 1", async () => {
    routedFetch();
    renderPage();
    await screen.findByText("Page 1 of 26");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("Page 2 of 26");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("Page 3 of 26");
    await userEvent.selectOptions(selectOf("Most lookups"), "Most lookups");
    expect(await screen.findByText("Page 1 of 26")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(await screen.findByRole("button", { name: "Next" }));
    await screen.findByText("Page 3 of 26");
    await userEvent.selectOptions(selectOf("All books (640 words)"), "Project Hail Mary (271 words)");
    expect(await screen.findByText("Page 1 of 11")).toBeInTheDocument();
  });

  it("Scenario: Reload keeps book, sort and page", async () => {
    const fetch = routedFetch();
    renderPage("?book=b1&sort=az&page=2");
    expect(await screen.findByText("Page 2 of 11")).toBeInTheDocument();
    expect(selectOf("Project Hail Mary (271 words)").value).toBe("b1");
    expect((selectOf("A to Z")).value).toBe("az");
    const last = fetch.mock.calls.map(([i]) => urlOf(i)).filter((u) => u.includes("/words")).pop() ?? "";
    expect(last).toContain("book=b1");
    expect(last).toContain("sort=az");
    expect(last).toContain("page=2");
  });

  it("Scenario: Back restores the previous table state", async () => {
    routedFetch();
    renderPage();
    await screen.findByText("Page 1 of 26");
    await userEvent.selectOptions(selectOf("Most lookups"), "Most lookups");
    await userEvent.selectOptions(selectOf("All books (640 words)"), "Project Hail Mary (271 words)");
    await screen.findByText("Page 1 of 11");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("Page 2 of 11");
    await userEvent.click(screen.getByRole("button", { name: "probe-back" }));
    expect(await screen.findByText("Page 1 of 11")).toBeInTheDocument();
    expect(selectOf("Most lookups").value).toBe("lookups");
    expect(selectOf("Project Hail Mary (271 words)").value).toBe("b1");
  });
});
