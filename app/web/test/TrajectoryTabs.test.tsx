import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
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

const T1 = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "English reading",
  foreignLanguage: "en",
  ownLanguage: "hu",
  createdAt: "2026-01-01T10:00:00.000Z",
};
const PRACTICE = `/trajectories/${T1.id}`;
const WORDS = `${PRACTICE}/words`;
const UPLOAD = `${PRACTICE}/upload`;
const PAGES = [PRACTICE, WORDS, UPLOAD];
const TABS = ["Practice", "Words", "Upload"];
const SESSION_ID = "33333333-3333-4333-8333-333333333333";
const SESSION_PATH = `${PRACTICE}/practice-sessions/${SESSION_ID}`;
const NOW = Date.UTC(2026, 0, 2);

const DETAIL = {
  trajectory: T1,
  bookCount: 1,
  wordCount: 1,
  lookupCount: 1,
  books: [{ id: "b1", title: "Project Hail Mary", wordCount: 1 }],
};
const WORD = {
  id: "en:propulsion",
  word: "propulsion",
  stem: "propulsion",
  lookupCount: 1,
  lastLookedUpAt: NOW,
  lastBookTitle: "Project Hail Mary",
  otherBookCount: 0,
  translated: true,
};
const SESSION = {
  id: SESSION_ID,
  setId: "22222222-2222-4222-8222-222222222222",
  startedAt: NOW,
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
  result: { words: 1, answered: 0, right: 0, wrong: 0, dontKnow: 0, hints: 0 },
};

const ANSWERS: Record<string, unknown> = {
  "/config.json": CONFIG,
  "/me": { userId: "u", email: "a@b.co" },
  "/health": { status: "ok", database: "ok", commit: "abc" },
  "/trajectories": { trajectories: [T1] },
  [PRACTICE]: DETAIL,
  [WORDS]: { words: [WORD], total: 1, translatedCount: 1, page: 1 },
  [`${PRACTICE}/translation-run`]: { run: null },
  [`${PRACTICE}/practice-sets`]: {
    translatedWordCount: 1,
    sets: [{ id: SESSION.setId, name: "Evening", wordCount: 1, createdAt: NOW, unfinishedSessionId: null }],
  },
  [SESSION_PATH]: SESSION,
};

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

/** Serves one trajectory with a word and a set. A path in `pending` gets no answer. Returns the paths requested so far. */
function serve(pending: string[] = []): string[] {
  const requested: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>((input) => {
      const { pathname } = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://localhost");
      requested.push(pathname);
      if (pending.includes(pathname)) return new Promise<Response>(() => undefined);
      const answer = ANSWERS[pathname];
      return answer === undefined ? json({ message: `Unexpected request ${pathname}` }, 404) : json(answer);
    }),
  );
  return requested;
}

/** What a test needs of the browser around the page: its address bar and its Back button. */
function Browser(): ReactNode {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <span data-testid="address">{pathname + search}</span>
      <button
        type="button"
        onClick={() => {
          void navigate(-1);
        }}
      >
        browser-back
      </button>
    </>
  );
}

/** Opens the app at this address for a signed-in user; returns what closes it. */
function openApp(start: string): () => void {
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
  const { unmount } = render(
    <MemoryRouter initialEntries={[start]}>
      <AuthProvider createClient={createClient}>
        <App />
      </AuthProvider>
      <Browser />
    </MemoryRouter>,
  );
  return unmount;
}

const address = (): string => screen.getByTestId("address").textContent;
const goBack = (): boolean => fireEvent.click(screen.getByRole("button", { name: "browser-back" }));

/** Waits for what only the page at this address has. */
async function untilContentOf(page: string): Promise<void> {
  if (page.endsWith("/words")) await screen.findByRole("table");
  else if (page.endsWith("/upload")) await screen.findByLabelText("Kindle vocab.db");
  else await screen.findByText("Evening");
}

const tabBars = (): HTMLElement[] => screen.queryAllByRole("navigation", { name: "Trajectory" });

/** The one bar of tabs, which has exactly the three links. */
function tabBar(): HTMLElement {
  const bars = tabBars();
  expect(bars).toHaveLength(1);
  const bar = bars[0] as HTMLElement;
  expect(tabsIn(bar).map((link) => link.textContent)).toEqual(TABS);
  return bar;
}

const tabsIn = (bar: HTMLElement): HTMLElement[] => within(bar).getAllByRole("link");
const tab = (name: string): HTMLElement => within(tabBar()).getByRole("link", { name });

function expectNoTabs(): void {
  expect(tabBars()).toHaveLength(0);
  for (const name of ["Practice", "Words"]) expect(screen.queryByRole("link", { name })).not.toBeInTheDocument();
}

/** The height of the phone's own bar at the bottom of the screen, in px. */
const SAFE_AREA = 34;

/**
 * Puts the stylesheets of the built page into the document, in the order of `main.tsx`; Vitest leaves
 * imported CSS empty. The test DOM drops a value with `env()`, so the safe area is filled in here, as
 * a phone does it.
 */
function applyStyles(): void {
  for (const file of ["design.css", "Header.css", "TrajectoryTabs.css", "TrajectoryLayout.css"]) {
    const style = document.createElement("style");
    style.dataset["test"] = file;
    style.textContent = readFileSync(join(import.meta.dirname, "../src", file), "utf8").replace(
      /env\(\s*safe-area-inset-bottom\s*(,[^)]*)?\)/g,
      `${String(SAFE_AREA)}px`,
    );
    document.head.append(style);
  }
}

/** The pixels of a computed length: a number of px, or a `calc()` that adds such lengths up, which the test DOM leaves as it is. */
function pixels(length: string): number {
  const terms = length
    .replace(/calc|[()]/g, "")
    .split("+")
    .map((term) => term.trim());
  for (const term of terms) expect(term, `a length in "${length}"`).toMatch(/^\d+(\.\d+)?(px)?$/);
  return terms.reduce((sum, term) => sum + parseFloat(term), 0);
}

/**
 * The root's computed scroll padding at the bottom, or "" without one. The test DOM keeps an element's
 * computed style when only its descendants change, which `:has()` depends on; a new attribute makes it look again.
 */
function rootScrollPadding(): string {
  const root = document.documentElement;
  root.toggleAttribute("data-restyle");
  return getComputedStyle(root).getPropertyValue("scroll-padding-bottom");
}

/** An element's computed distances from the edges of the screen. The test DOM does not split `inset` into its sides. */
function insets(el: HTMLElement): { bottom: string; left: string; right: string } {
  const style = getComputedStyle(el);
  const [top = "", right = top, bottom = top, left = right] = style.getPropertyValue("inset").split(/\s+/);
  return { bottom: style.bottom || bottom, left: style.left || left, right: style.right || right };
}

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});

afterEach(() => {
  for (const style of document.head.querySelectorAll("style[data-test]")) style.remove();
  document.documentElement.removeAttribute("data-restyle");
  document.documentElement.scrollTop = 0;
  resetViewport();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Trajectory tabs", () => {
  for (const [title, width, height] of [
    ["Scenario: Tabs open the three pages", 1280, 800],
    ["Scenario: Tabs open the three pages (phone)", 390, 844],
  ] as const) {
    it(title, async () => {
      setViewport(width, height);
      const requested = serve();
      openApp(PRACTICE);
      await untilContentOf(PRACTICE);
      const header = screen.getByRole("banner");
      for (const [name, page] of [
        ["Words", WORDS],
        ["Upload", UPLOAD],
        ["Practice", PRACTICE],
      ] as const) {
        await userEvent.click(tab(name));
        await untilContentOf(page);
        expect(address()).toBe(page);
      }
      // No reload: the frame is still the same, and nothing that only the start of the app needs was read again.
      expect(screen.getByRole("banner")).toBe(header);
      for (const path of ["/config.json", "/me", PRACTICE]) {
        expect(requested.filter((r) => r === path), path).toHaveLength(1);
      }
    });
  }

  it("Scenario: Tabs open the three pages (from the top of the page)", async () => {
    setPhone();
    serve();
    openApp(PRACTICE);
    await untilContentOf(PRACTICE);
    const root = document.documentElement;
    const settle = () =>
      act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });

    root.scrollTop = 900;
    await userEvent.click(tab("Words"));
    await untilContentOf(WORDS);
    await waitFor(() => {
      expect(root.scrollTop).toBe(0);
    });

    // A new sort changes the address of the same page, so the position stays.
    root.scrollTop = 900;
    await userEvent.selectOptions(screen.getByRole("combobox", { name: /sort/i }), "az");
    await waitFor(() => {
      expect(address()).toBe(`${WORDS}?sort=az`);
    });
    await settle();
    expect(root.scrollTop).toBe(900);

    await userEvent.click(tab("Upload"));
    await untilContentOf(UPLOAD);
    await waitFor(() => {
      expect(root.scrollTop).toBe(0);
    });

    // The browser itself restores the position for Back, so the app leaves it alone.
    root.scrollTop = 700;
    goBack();
    await untilContentOf(WORDS);
    await settle();
    expect(root.scrollTop).toBe(700);
  });

  it("Scenario: Current tab is marked", async () => {
    serve();
    applyStyles();
    // Also with a book and a sort in the address, which are not part of the tab's link.
    for (const start of [WORDS, `${WORDS}?book=b1&sort=az`]) {
      const close = openApp(start);
      await untilContentOf(WORDS);
      expect(tab("Words")).toHaveAttribute("aria-current", "page");
      expect(tab("Words")).toHaveAttribute("href", WORDS);
      for (const name of ["Practice", "Upload"]) expect(tab(name), name).not.toHaveAttribute("aria-current");

      const look = (name: string) => {
        const { fontWeight, textDecoration } = getComputedStyle(tab(name));
        return { bold: fontWeight === "bold" || Number(fontWeight) >= 600, underlined: textDecoration.includes("underline") };
      };
      expect(look("Words")).toEqual({ bold: true, underlined: true });
      for (const name of ["Practice", "Upload"]) expect(look(name), name).toEqual({ bold: false, underlined: false });
      close();
    }

    // The mark goes with the page: Practice, whose address starts all three, has it only for itself.
    for (const [page, current] of [
      [PRACTICE, "Practice"],
      [UPLOAD, "Upload"],
    ] as const) {
      const close = openApp(page);
      await untilContentOf(page);
      for (const name of TABS) expect(tab(name).getAttribute("aria-current"), `${name} at ${page}`).toBe(name === current ? "page" : null);
      close();
    }
  });

  it("Scenario: Tabs are in the header on a wide screen", async () => {
    setViewport(760, 800);
    applyStyles();
    serve();
    for (const page of PAGES) {
      const close = openApp(page);
      await untilContentOf(page);
      // The only bar in the document, so there is none at the bottom.
      const bar = tabBar();
      expect(screen.getByRole("banner"), page).toContainElement(bar);
      for (let at: HTMLElement | null = bar; at !== null; at = at.parentElement) {
        expect(getComputedStyle(at).position, page).not.toMatch(/fixed|sticky/);
        expect(getComputedStyle(at).display, page).not.toBe("none");
      }
      for (const link of tabsIn(bar)) {
        expect(getComputedStyle(link).display, link.textContent).not.toMatch(/^(inline|none)$/);
        expect(parseFloat(getComputedStyle(link).minHeight), link.textContent).toBeGreaterThanOrEqual(44);
      }
      close();
    }
  });

  it("Scenario: Tabs are in the header on a wide screen (while the details load)", async () => {
    setViewport(760, 800);
    serve([PRACTICE]);
    openApp(WORDS);
    expect(await screen.findByText("Loading…")).toBeInTheDocument();
    expect(screen.getByRole("banner")).toContainElement(tabBar());
  });

  // The test DOM has no layout: the next two tests check the computed styles that decide where the tabs are.
  it("Scenario: Tabs are at the bottom of a phone screen", async () => {
    setPhone();
    applyStyles();
    serve();
    for (const page of PAGES) {
      const close = openApp(page);
      await untilContentOf(page);
      const bar = tabBar();
      const header = screen.getByRole("banner");
      expect(header, page).not.toContainElement(bar);
      for (const name of TABS) expect(within(header).queryByRole("link", { name }), page).not.toBeInTheDocument();

      // Fixed to the bottom edge from side to side, so it needs no scrolling and is as wide as the screen.
      const style = getComputedStyle(bar);
      expect(style.position, page).toBe("fixed");
      expect(style.display, page).toBe("flex");
      for (const [side, value] of Object.entries(insets(bar))) expect(parseFloat(value), `${side} at ${page}`).toBe(0);
      for (const el of [bar, ...bar.querySelectorAll<HTMLElement>("*")]) {
        const { width, minWidth, whiteSpace } = getComputedStyle(el);
        for (const value of [width, minWidth]) {
          if (value.endsWith("px")) expect(parseFloat(value), page).toBeLessThanOrEqual(390);
        }
        expect(whiteSpace, page).not.toMatch(/nowrap|^pre$/);
      }
      for (const link of tabsIn(bar)) {
        expect(getComputedStyle(link).display, link.textContent).not.toMatch(/^(inline|none)$/);
        expect(parseFloat(getComputedStyle(link).minHeight), link.textContent).toBeGreaterThanOrEqual(56);
      }
      // The open "Account" menu, which is in the header, is above the tabs.
      expect(Number(getComputedStyle(header).zIndex), page).toBeGreaterThan(Number(style.zIndex));
      close();
    }
  });

  it("Scenario: Bottom tabs cover no content", async () => {
    setPhone();
    applyStyles();
    serve();
    for (const page of PAGES) {
      const close = openApp(page);
      await untilContentOf(page);
      const bar = tabBar();
      const { paddingBottom, borderTopWidth } = getComputedStyle(bar);
      // The bar goes on below the tabs, behind the phone's own bar, which would cover them otherwise.
      expect(pixels(paddingBottom), page).toBe(SAFE_AREA);
      const linkHeight = Math.max(...tabsIn(bar).map((link) => parseFloat(getComputedStyle(link).minHeight)));
      const barHeight = linkHeight + parseFloat(borderTopWidth || "0") + SAFE_AREA;
      expect(barHeight, page).toBeGreaterThanOrEqual(56 + SAFE_AREA);

      // Scrolled to its end, the page has free space as high as the bar below its last text or control.
      expect(pixels(getComputedStyle(screen.getByRole("main")).paddingBottom), page).toBeGreaterThan(barHeight);
      // What the browser scrolls into view, such as a focused control, stops above the bar.
      expect(pixels(rootScrollPadding()), page).toBeGreaterThan(barHeight);
      close();
    }

    // With the tabs in the header, the page ends with its own space alone.
    setViewport(760, 800);
    const close = openApp(PRACTICE);
    await untilContentOf(PRACTICE);
    expect(getComputedStyle(screen.getByRole("main")).paddingBottom).toBe("56px");
    expect(rootScrollPadding()).toMatch(/^(|0|0px|auto)$/);
    close();
  });

  it("Scenario: Other pages have no trajectory tabs", async () => {
    for (const [width, height] of [
      [1280, 800],
      [390, 844],
    ] as const) {
      setViewport(width, height);
      serve();
      // Control: a trajectory's own page has the tabs, and they go when the user leaves for the list.
      let close = openApp(PRACTICE);
      await untilContentOf(PRACTICE);
      tabBar();
      await userEvent.click(screen.getByRole("link", { name: "Kindle Vocab" }));
      expect(await screen.findByRole("link", { name: T1.name })).toBeInTheDocument();
      expect(address()).toBe("/");
      expectNoTabs();
      close();

      close = openApp("/");
      expect(await screen.findByRole("link", { name: T1.name })).toBeInTheDocument();
      expectNoTabs();
      close();

      close = openApp(`${PRACTICE}/practice/${SESSION_ID}`);
      expect(await screen.findByRole("heading", { name: "thimble" })).toBeInTheDocument();
      expectNoTabs();
      close();
    }
  });
});
