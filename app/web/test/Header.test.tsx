import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { MemoryRouter, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { AuthProvider } from "../src/AuthProvider.tsx";
import type { AuthClient, CreateAuthClient } from "../src/auth.ts";
import { resetViewport, setPhone, setViewport } from "./viewport.ts";

const API = "https://api.example.invalid";
const CONFIG = {
  issuerUrl: "https://cognito-idp.eu-central-1.amazonaws.com/pool-1",
  clientId: "client-1",
  cognitoDomain: "vocab-test.auth.eu-central-1.amazoncognito.com",
};
const EMAIL = "reader@example.com";
const COMMIT = "3a0ec98f12d4b7e6a9c0";

const T1 = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "English reading",
  foreignLanguage: "en",
  ownLanguage: "hu",
  createdAt: "2026-01-01T10:00:00.000Z",
};
const T1_PATH = `/trajectories/${T1.id}`;
const SESSION_ID = "33333333-3333-4333-8333-333333333333";
const SESSION_PATH = `${T1_PATH}/practice-sessions/${SESSION_ID}`;
const STARTED_AT = Date.UTC(2026, 0, 2);

const RESULT = { words: 1, answered: 0, right: 0, wrong: 0, dontKnow: 0, hints: 0 };
const SESSION = {
  id: SESSION_ID,
  setId: "22222222-2222-4222-8222-222222222222",
  startedAt: STARTED_AT,
  endedAt: null,
  words: [
    {
      wordId: "en:thimble",
      word: "thimble",
      translation: { lemma: "thimble", meanings: [{ partOfSpeech: "noun", translations: ["gyűszű"], hint: null }] },
      sentence: "A sentence with thimble in it.",
      answer: null,
    },
  ],
  result: RESULT,
};

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

/** Serves one empty trajectory and one practice session of it to the user with this email address. */
function serve(email = EMAIL) {
  const answers: Record<string, unknown> = {
    "GET /config.json": CONFIG,
    "GET /me": { userId: "6f1c2b0e-8d3a-4c55-9a43-1f2b3c4d5e6f", email },
    "GET /health": { status: "ok", database: "ok", commit: COMMIT },
    "GET /trajectories": { trajectories: [T1] },
    [`GET ${T1_PATH}`]: { trajectory: T1, bookCount: 0, wordCount: 0, lookupCount: 0, books: [] },
    [`GET ${T1_PATH}/words`]: { words: [], total: 0, translatedCount: 0, page: 1 },
    [`GET ${T1_PATH}/translation-run`]: { run: null },
    [`GET ${SESSION_PATH}`]: SESSION,
    [`POST ${SESSION_PATH}/end`]: { endedAt: STARTED_AT + 60_000, result: RESULT },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>((input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://localhost");
      const request = `${init?.method ?? "GET"} ${url.pathname}`;
      const answer = answers[request];
      return answer === undefined ? json({ message: `Unexpected request ${request}` }, 404) : json(answer);
    }),
  );
}

/** Stands in for the browser's Back button, which is outside the page. */
function BrowserBack() {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => {
        void navigate(-1);
      }}
    >
      browser-back
    </button>
  );
}

/** Goes back without a press on the page: only a `click`, and no `pointerdown`, which would close the menu by itself. */
function goBack() {
  fireEvent.click(screen.getByRole("button", { name: "browser-back" }));
}

/** Opens the app at `address` for a signed-in user. */
function openApp(address = "/") {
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
    <MemoryRouter initialEntries={[address]}>
      <AuthProvider createClient={createClient}>
        <App />
      </AuthProvider>
      <BrowserBack />
    </MemoryRouter>,
  );
}

const pageTitle = (name: string) => screen.findByRole("heading", { level: 1, name });
const account = () => screen.getByRole("button", { name: "Account" });

/** The header, which has to hold the link to the list and the "Account" menu. */
function expectHeader() {
  const header = within(screen.getByRole("banner"));
  expect(header.getByRole("link", { name: "Kindle Vocab" })).toBeInTheDocument();
  expect(header.getByRole("button", { name: "Account" })).toBeInTheDocument();
}

function expectNoHeader() {
  expect(screen.queryByText("Kindle Vocab")).not.toBeInTheDocument();
  expect(screen.queryByText("Account")).not.toBeInTheDocument();
  expect(screen.queryByRole("banner")).not.toBeInTheDocument();
}

function expectMenuClosed(email = EMAIL) {
  expect(screen.queryByText(email)).not.toBeInTheDocument();
  expect(screen.queryByText(/Version:/)).not.toBeInTheDocument();
  expect(screen.queryByText(/API:/)).not.toBeInTheDocument();
  expect(screen.queryByText("Sign out")).not.toBeInTheDocument();
  expect(account()).toHaveAttribute("aria-expanded", "false");
}

/** Presses "Account" and waits for the whole menu. */
async function openMenu(email = EMAIL) {
  await userEvent.click(await screen.findByRole("button", { name: "Account" }));
  expect(screen.getByText(email)).toBeInTheDocument();
  expect(await screen.findByText("Version: 3a0ec98")).toBeInTheDocument();
  expect(screen.getByRole("status").parentElement?.textContent).toBe("API: ok");
  expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  expect(account()).toHaveAttribute("aria-expanded", "true");
}

/** Moves the focus with the Tab key until it is on this element, which has to be a few steps away at most. */
async function tabUntil(target: HTMLElement, shift: boolean) {
  for (let step = 0; step < 5 && document.activeElement !== target; step += 1) await userEvent.tab({ shift });
  expect(target).toHaveFocus();
}
const tabBackTo = (target: HTMLElement) => tabUntil(target, true);
const tabOnTo = (target: HTMLElement) => tabUntil(target, false);

/** Puts the stylesheets of the built page into the document, in the order of `main.tsx`. */
function applyStyles() {
  for (const file of ["design.css", "Header.css", "TrajectoryTabs.css"]) {
    const style = document.createElement("style");
    style.dataset["test"] = file;
    style.textContent = readFileSync(join(import.meta.dirname, "../src", file), "utf8");
    document.head.append(style);
  }
}

/** Whether a long word in this element wraps; `overflow-wrap` is inherited. */
function wrapsAnywhere(el: HTMLElement): boolean {
  for (let at: HTMLElement | null = el; at !== null; at = at.parentElement) {
    const value = getComputedStyle(at).getPropertyValue("overflow-wrap");
    if (value !== "" && value !== "normal") return value === "anywhere" || value === "break-word";
  }
  return false;
}

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});

afterEach(() => {
  for (const style of document.head.querySelectorAll("style[data-test]")) style.remove();
  resetViewport();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Header", () => {
  it("Scenario: Header is on the list and on a trajectory's page", async () => {
    serve();
    const list = openApp();
    await pageTitle("Trajectories");
    expectHeader();
    await userEvent.click(await screen.findByRole("link", { name: T1.name }));
    await pageTitle(T1.name);
    expectHeader();
    list.unmount();

    for (const address of [T1_PATH, `${T1_PATH}/words`, `${T1_PATH}/upload`]) {
      const view = openApp(address);
      await pageTitle(T1.name);
      expectHeader();
      // The app's name is no heading: the page's own title is the only one of its level.
      expect(screen.getAllByRole("heading", { level: 1 }), address).toHaveLength(1);
      view.unmount();
    }
  });

  it("Scenario: App name links to the list", async () => {
    serve();
    openApp(T1_PATH);
    await pageTitle(T1.name);
    expect(screen.queryByRole("heading", { name: "Trajectories" })).not.toBeInTheDocument();
    await userEvent.click(within(screen.getByRole("banner")).getByRole("link", { name: "Kindle Vocab" }));
    await pageTitle("Trajectories");
    expect(await screen.findByRole("link", { name: T1.name })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: T1.name })).not.toBeInTheDocument();
  });

  it("Scenario: Practice session has no header", async () => {
    serve();
    openApp(`${T1_PATH}/practice/${SESSION_ID}`);
    await pageTitle("thimble");
    expectNoHeader();
    await userEvent.click(screen.getByRole("button", { name: "End Practice" }));
    expect(await screen.findByText(/^0 of 1 words/)).toBeInTheDocument();
    expectNoHeader();
    // Control: the same app has its header again once the user leaves the result.
    await userEvent.click(screen.getByRole("link", { name: "Back to the trajectory" }));
    await pageTitle(T1.name);
    expectHeader();
  });
});

describe("Account menu", () => {
  it("Scenario: Account menu is closed at first", async () => {
    serve();
    openApp();
    await pageTitle("Trajectories");
    await screen.findByRole("link", { name: T1.name });
    expectMenuClosed();
  });

  it("Scenario: Account menu opens on a press", async () => {
    serve();
    openApp();
    const button = await screen.findByRole("button", { name: "Account" });
    await userEvent.click(button);
    const header = within(screen.getByRole("banner"));
    expect(header.getByText("reader@example.com")).toBeInTheDocument();
    expect(await header.findByText("Version: 3a0ec98")).toBeInTheDocument();
    expect(header.getByRole("status").parentElement?.textContent).toBe("API: ok");
    expect(header.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
    expect(button).toHaveAttribute("aria-expanded", "true");
  });

  it("Scenario: Press outside closes the Account menu", async () => {
    serve();
    openApp();
    const title = await pageTitle("Trajectories");
    // A press inside the menu leaves it open.
    await openMenu();
    await userEvent.click(screen.getByText(EMAIL));
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();

    await userEvent.click(title);
    expectMenuClosed();

    await openMenu();
    await userEvent.click(screen.getByRole("banner"));
    expectMenuClosed();

    // Some phone browsers send no click for a press on plain text.
    await openMenu();
    fireEvent.pointerDown(title);
    await waitFor(() => {
      expectMenuClosed();
    });
  });

  it("Scenario: Escape closes the Account menu", async () => {
    serve();
    openApp();
    await openMenu();
    // Another key leaves it open.
    await userEvent.keyboard("a");
    expect(screen.getByText(EMAIL)).toBeInTheDocument();
    // The focus is in the menu, and goes back to "Account" with it.
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Sign out" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expectMenuClosed();
    expect(account()).toHaveFocus();
  });

  it("Scenario: Following the app name with the keyboard closes the Account menu", async () => {
    serve();
    openApp(T1_PATH);
    await pageTitle(T1.name);
    await openMenu();
    // The app's name comes before "Account", which has the focus after the press.
    const appName = screen.getByRole("link", { name: "Kindle Vocab" });
    await tabBackTo(appName);
    // Moving the focus alone leaves the menu open: it is the change of page that closes it.
    expect(screen.getByText(EMAIL)).toBeInTheDocument();

    await userEvent.keyboard("{Enter}");
    await pageTitle("Trajectories");
    expectMenuClosed();
    // The header stays, and with it the focus on the link that was followed.
    expect(appName).toHaveFocus();

    // The menu still opens on the new page.
    await openMenu();
  });

  for (const [title, width, height] of [
    ["Scenario: Following a tab with the keyboard closes the Account menu", 1280, 800],
    ["Scenario: Following a tab with the keyboard closes the Account menu (phone)", 390, 844],
  ] as const) {
    it(title, async () => {
      setViewport(width, height);
      serve();
      openApp(T1_PATH);
      await pageTitle(T1.name);
      await openMenu();
      const words = within(screen.getByRole("navigation", { name: "Trajectory" })).getByRole("link", { name: "Words" });
      // In the header the tabs come before "Account", at the bottom of a phone screen after the menu.
      if (width >= 760) await tabBackTo(words);
      else await tabOnTo(words);
      // Moving the focus alone leaves the menu open: it is the change of page that closes it.
      expect(screen.getByText(EMAIL)).toBeInTheDocument();

      await userEvent.keyboard("{Enter}");
      await waitFor(() => {
        expect(words).toHaveAttribute("aria-current", "page");
      });
      expect(await screen.findByText("No words yet. Upload a Kindle vocab.db first.")).toBeInTheDocument();
      // The form is on Practice alone.
      expect(screen.queryByRole("button", { name: "Create set" })).not.toBeInTheDocument();
      expectMenuClosed();
      // The header stays, and with it the focus on the tab that was followed.
      expect(words).toHaveFocus();
    });
  }

  it("Scenario: Browser's Back closes the Account menu", async () => {
    serve();
    openApp();
    await userEvent.click(await screen.findByRole("link", { name: T1.name }));
    await pageTitle(T1.name);
    await openMenu();

    goBack();
    await pageTitle("Trajectories");
    expectMenuClosed();
    // The button is the same one as before, so it keeps the focus.
    expect(account()).toHaveFocus();
  });
});

describe("Header on a phone", () => {
  // The test DOM has no layout: this checks the header's computed styles, with its real stylesheets.
  it("Scenario: Header fits a phone", async () => {
    setPhone();
    const email = `${"m".repeat(48)}@example.com`;
    expect(email).toHaveLength(60);
    for (const [address, title] of [
      ["/", "Trajectories"],
      [T1_PATH, T1.name],
    ] as const) {
      serve(email);
      const view = openApp(address);
      await pageTitle(title);
      await openMenu(email);
      applyStyles();

      const header = screen.getByRole("banner");
      // The header has its own styles: one row, with room at both sides.
      expect(getComputedStyle(header).display).toBe("flex");
      expect(parseFloat(getComputedStyle(header).paddingLeft)).toBeGreaterThan(0);
      expect(parseFloat(getComputedStyle(header).paddingRight)).toBeGreaterThan(0);
      for (const el of [header, ...header.querySelectorAll<HTMLElement>("*")]) {
        const style = getComputedStyle(el);
        for (const width of [style.width, style.minWidth]) {
          if (width.endsWith("px")) expect(parseFloat(width), el.className).toBeLessThanOrEqual(390);
        }
        expect(style.whiteSpace, el.className).not.toMatch(/nowrap|^pre$/);
      }
      expect(wrapsAnywhere(screen.getByText(email))).toBe(true);

      const controls = [
        screen.getByRole("link", { name: "Kindle Vocab" }),
        account(),
        screen.getByRole("button", { name: "Sign out" }),
      ];
      for (const control of controls) {
        const style = getComputedStyle(control);
        expect(parseFloat(style.minHeight), control.textContent).toBeGreaterThanOrEqual(44);
        // A minimum height has no effect on an inline element, which a link is by default.
        expect(style.display, control.textContent).not.toBe("inline");
      }
      view.unmount();
      for (const style of document.head.querySelectorAll("style[data-test]")) style.remove();
    }
  });
});
