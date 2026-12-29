import { render, screen, waitFor } from "@testing-library/react";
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

const T1 = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "English reading",
  foreignLanguage: "en",
  ownLanguage: "hu",
  createdAt: "2026-01-01T10:00:00.000Z",
};

const detail = (books: number, words: number, lookups: number) => ({
  trajectory: T1,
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

function routedFetch(opts: { detail: () => Promise<Response>; upload?: () => Promise<Response> }) {
  const fetch = vi.fn<typeof globalThis.fetch>((input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(url, "http://localhost").pathname;
    if (path.endsWith("/config.json")) return json(CONFIG, 200);
    if (path.endsWith("/me")) return json({ userId: "u", email: "a@b.co" }, 200);
    if (path.endsWith("/uploads") && init?.method === "POST") {
      return (opts.upload ?? (() => json({ booksAdded: 0, wordsAdded: 0, lookupsAdded: 0, lookupsSkipped: 0 }, 200)))();
    }
    if (path.endsWith("/words")) return json(wordPage, 200);
    if (path === `/trajectories/${T1.id}`) return opts.detail();
    if (path.endsWith("/trajectories")) return json({ trajectories: [T1] }, 200);
    return json({ status: "ok", database: "ok", commit: "abc" }, 200);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function renderAt(entry: string) {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider createClient={(() => makeClient() as unknown as AuthClient) satisfies CreateAuthClient}>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

const page = `/trajectories/${T1.id}`;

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
    expect(await screen.findByText("4 books, 640 words, 733 lookups")).toBeInTheDocument();
  });

  it("Scenario: Page shows name, languages and totals", async () => {
    routedFetch({ detail: () => json(detail(4, 640, 733), 200) });
    renderAt(page);
    expect(await screen.findByText("4 books, 640 words, 733 lookups")).toBeInTheDocument();
    expect(screen.getByText(T1.name)).toBeInTheDocument();
    expect(screen.getByText("English → Hungarian")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "<<<" })).toHaveAttribute("href", "/");
  });

  it("Scenario: Back link returns to the list", async () => {
    routedFetch({ detail: () => json(detail(4, 640, 733), 200) });
    renderAt(page);
    await userEvent.click(await screen.findByRole("link", { name: "<<<" }));
    expect(await screen.findByRole("heading", { name: "Trajectories" })).toBeInTheDocument();
    expect(screen.queryByText("4 books, 640 words, 733 lookups")).not.toBeInTheDocument();
  });

  it("Scenario: Page without words shows the empty message", async () => {
    routedFetch({ detail: () => json(detail(0, 0, 0), 200) });
    renderAt(page);
    expect(await screen.findByText("No words yet. Upload a Kindle vocab.db first.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("Scenario: Unknown trajectory page shows not found", async () => {
    routedFetch({ detail: () => json({ message: "Trajectory not found" }, 404) });
    renderAt(page);
    expect(await screen.findByText("Trajectory not found")).toBeInTheDocument();
    expect(screen.queryByText(/books, .* words/)).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Kindle vocab.db")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Upload" })).not.toBeInTheDocument();
  });
});

describe("Trajectory page upload", () => {
  it("Scenario: Trajectory page has the upload controls", async () => {
    routedFetch({ detail: () => json(detail(4, 640, 733), 200) });
    renderAt(page);
    await screen.findByText("4 books, 640 words, 733 lookups");
    expect(screen.getByLabelText("Kindle vocab.db")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload" })).toBeDisabled();
    await userEvent.upload(screen.getByLabelText("Kindle vocab.db"), new File(["x"], "vocab.db"));
    expect(screen.getByRole("button", { name: "Upload" })).toBeEnabled();
    // The list has no upload of its own, also once its rows are there.
    await userEvent.click(screen.getByRole("link", { name: "<<<" }));
    expect(await screen.findByRole("heading", { name: "Trajectories" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: T1.name })).toBeInTheDocument();
    expect(screen.queryByLabelText("Kindle vocab.db")).not.toBeInTheDocument();
    expect(document.querySelector('input[type="file"]')).toBeNull();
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
    renderAt(page);
    await screen.findByText("4 books, 640 words, 733 lookups");
    await userEvent.upload(screen.getByLabelText("Kindle vocab.db"), new File(["x"], "vocab.db"));
    await userEvent.click(screen.getByRole("button", { name: "Upload" }));
    await waitFor(() => {
      expect(screen.getByText("Uploading…")).toBeInTheDocument();
    });
    resolve(new Response(JSON.stringify({ booksAdded: 0, wordsAdded: 0, lookupsAdded: 0, lookupsSkipped: 0 }), { status: 200 }));
    expect(await screen.findByText("Nothing new in this file.")).toBeInTheDocument();
    expect(screen.queryByText("Uploading…")).not.toBeInTheDocument();
  });
});
