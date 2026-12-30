import { TRANSLATION_RUN_MESSAGES } from "@vocab/contracts";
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

type Counts = { total: number; translated: number };
/** The words of the whole trajectory, and those looked up in the book "Project Hail Mary" (`b1`). */
type Holding = { all: Counts; hailMary: Counts };

const FULL_FIXTURE: Holding = { all: { total: 640, translated: 0 }, hailMary: { total: 271, translated: 0 } };
const fourWords = (translated: number): Holding => ({
  all: { total: 4, translated },
  hailMary: { total: 3, translated: Math.min(translated, 3) },
});

const detailOf = ({ all, hailMary }: Holding) => ({
  trajectory: T1,
  bookCount: 2,
  wordCount: all.total,
  lookupCount: all.total,
  books: [
    { id: "b1", title: "Project Hail Mary", wordCount: hailMary.total },
    { id: "b2", title: "Another Book", wordCount: all.total - hailMary.total },
  ],
});

/** One page of words `word0`, `word1`, …, of which the first `translated` have a translation. */
const wordsPage = ({ total, translated }: Counts, page: number) => ({
  words: Array.from({ length: Math.min(25, total - (page - 1) * 25) }, (_, i) => (page - 1) * 25 + i).map((n) => ({
    id: `en:word${String(n)}`,
    word: `word${String(n)}`,
    stem: `word${String(n)}`,
    lookupCount: 1,
    lastLookedUpAt: Date.UTC(2021, 2, 2, 12, 0, 0),
    lastBookTitle: "Project Hail Mary",
    otherBookCount: 0,
    translated: n < translated,
  })),
  total,
  translatedCount: translated,
  page,
});

const STARTED = {
  id: "22222222-2222-4222-8222-222222222222",
  scope: "missing",
  book: null,
  total: 3,
  translated: 0,
  failed: 0,
  startedAt: 1_700_000_000_000,
  endedAt: null,
};

const json = (body: unknown, status: number) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

const urlOf = (input: Parameters<typeof globalThis.fetch>[0]): string =>
  typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

/** Serves a trajectory that never had a run; with `refusal`, the API refuses to start one. */
function routedFetch(holding: Holding, refusal?: { status: number; message: string }) {
  let started = false;
  const fetch = vi.fn<typeof globalThis.fetch>((input, init) => {
    const url = new URL(urlOf(input), "http://localhost");
    const path = url.pathname;
    if (path.endsWith("/config.json")) return json(CONFIG, 200);
    if (path.endsWith("/me")) return json({ userId: "u", email: "a@b.co" }, 200);
    if (path.endsWith("/translation-run")) {
      if (init?.method !== "POST") return json({ run: started ? STARTED : null }, 200);
      if (refusal !== undefined) return json({ message: refusal.message }, refusal.status);
      started = true;
      return json({ run: STARTED }, 201);
    }
    if (path.endsWith("/words")) {
      const counts = url.searchParams.get("book") === "b1" ? holding.hailMary : holding.all;
      return json(wordsPage(counts, Number(url.searchParams.get("page") ?? "1")), 200);
    }
    if (path === `/trajectories/${T1.id}`) return json(detailOf(holding), 200);
    return json({ trajectories: [T1] }, 200);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

/** The requests to start a run sent so far, with their parsed bodies. */
const starts = (fetch: ReturnType<typeof routedFetch>) =>
  fetch.mock.calls
    .filter(([input, init]) => urlOf(input).includes("/translation-run") && init?.method === "POST")
    .map(([input, init]) => ({
      url: urlOf(input),
      body: typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined,
    }));

const RUN_URL = `${API}/trajectories/${T1.id}/translation-run`;

/**
 * Opens the trajectory's Words page and waits for its table; returns what closes the page. With
 * `wordsMoved`, only a page at the address of Words will do.
 */
async function openPage(search = "", { wordsMoved = false } = {}): Promise<() => void> {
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
    <MemoryRouter initialEntries={[`/trajectories/${T1.id}/words${search}`]}>
      <AuthProvider createClient={createClient}>
        <App />
        {!wordsMoved && <UntilWordsMoves />}
      </AuthProvider>
    </MemoryRouter>,
  );
  await screen.findByRole("table");
  return unmount;
}

/** Presses the button with exactly this name, once it can be pressed. */
async function press(name: string): Promise<void> {
  const button = await screen.findByRole("button", { name });
  await waitFor(() => {
    expect(button).toBeEnabled();
  });
  await userEvent.click(button);
}

const rowOf = (word: string): HTMLElement =>
  screen.getByRole("button", { name: word }).closest("tr") as HTMLTableRowElement;

/** Long enough for a request that is wrongly sent, or sent twice, or a focus wrongly moved, to show up. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const button = (name: string): HTMLElement => screen.getByRole("button", { name });
const tick = (word: string): Promise<void> => userEvent.click(screen.getByRole("checkbox", { name: `Select ${word}` }));
const confirmationBox = (): HTMLElement => screen.getByRole("group", { name: "Confirm the translation" });

/** Records what is scrolled into view. The test DOM has no layout: every element is on screen, at 0 × 0. */
const watchScrolling = () => vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);

/** Puts every element below the screen, so a page that measures the box first finds it off screen. */
const placeOffScreen = () =>
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, window.innerHeight + 100, 300, 120));

/** Presses an action, and checks that its confirmation is shown, is scrolled to as a whole and has the focus on "Start". */
async function expectOpens(scroll: ReturnType<typeof watchScrolling>, action: string, text: string): Promise<void> {
  scroll.mockClear();
  await press(action);
  expect(await screen.findByText(text)).toBeInTheDocument();
  await waitFor(() => {
    expect(button("Start")).toHaveFocus();
  });
  await waitFor(() => {
    expect(scroll.mock.contexts).toContain(confirmationBox());
  });
  expect(within(confirmationBox()).getByText(text)).toBeInTheDocument();
  expect(confirmationBox()).toContainElement(button("Start"));
  expect(confirmationBox()).toContainElement(button("Cancel"));
}

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// Every case of a scenario is inside its one test: each test here is named after a scenario.
describe("Starting a translation run", () => {
  it("Scenario: Page shows how many words are translated", async () => {
    routedFetch({ all: { total: 640, translated: 412 }, hailMary: { total: 271, translated: 200 } });
    await openPage();
    expect(await screen.findByText("412 of 640 words translated")).toBeInTheDocument();
  });

  it("Scenario: Translated word is marked for screen readers", async () => {
    routedFetch({ all: { total: 2, translated: 1 }, hailMary: { total: 1, translated: 1 } });
    await openPage();
    expect(within(rowOf("word0")).getByLabelText("Translated")).toBeInTheDocument();
    expect(within(rowOf("word1")).queryByLabelText("Translated")).not.toBeInTheDocument();
    expect(rowOf("word1")).not.toHaveTextContent("✓");
  });

  it("Scenario: Translate missing confirms the untranslated words", async () => {
    const fetch = routedFetch(fourWords(1));
    const scroll = watchScrolling();
    placeOffScreen();
    await openPage();
    await expectOpens(scroll, "Translate missing", "Words to translate: 3. Translations to replace: 0.");
    expect(button("Start")).toBeEnabled();
    expect(button("Cancel")).toBeEnabled();

    // Another action takes over the open confirmation, and is shown as clearly as a new one.
    await expectOpens(scroll, "Translate all", "Words to translate: 4. Translations to replace: 1.");
    await expectOpens(scroll, "Translate missing", "Words to translate: 3. Translations to replace: 0.");
    await settle();
    expect(starts(fetch)).toEqual([]);
  });

  it("Scenario: Translate all confirms the replacements", async () => {
    routedFetch(fourWords(4));
    const scroll = watchScrolling();
    placeOffScreen();
    await openPage();
    await expectOpens(scroll, "Translate all", "Words to translate: 4. Translations to replace: 4.");

    // Ticking a word while the confirmation is open leaves the focus and the scrolling to the user.
    scroll.mockClear();
    await tick("word0");
    await settle();
    expect(screen.getByRole("checkbox", { name: "Select word0" })).toHaveFocus();
    expect(scroll).not.toHaveBeenCalled();

    await expectOpens(scroll, "Translate selected", "Words to translate: 1. Translations to replace: 1.");
    await expectOpens(scroll, "Translate all", "Words to translate: 4. Translations to replace: 4.");
  });

  it("Scenario: Translate missing on the full fixture confirms 640 words", async () => {
    routedFetch(FULL_FIXTURE);
    const scroll = watchScrolling();
    await openPage();
    await press("Translate missing");
    expect(await screen.findByText("Words to translate: 640. Translations to replace: 0.")).toBeInTheDocument();
    await waitFor(() => {
      expect(button("Start")).toHaveFocus();
    });
    // The box is on screen here, so the page must not move: only a "nearest" scroll leaves it in place.
    for (const [options] of scroll.mock.calls) expect(options).toMatchObject({ block: "nearest" });

    // Paging while the confirmation is open leaves the focus and the scrolling to the user.
    scroll.mockClear();
    await press("Next");
    await screen.findByText("Page 2 of 26");
    await settle();
    expect(screen.getByText("Words to translate: 640. Translations to replace: 0.")).toBeInTheDocument();
    expect(button("Next")).toHaveFocus();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("Scenario: Confirmed action starts the run", async () => {
    const cases = [
      { search: "?book=b1", action: "Translate missing", body: { scope: "missing", book: "b1" } },
      // With no book chosen the request names none, and the other action sends its own scope.
      { search: "", action: "Translate all", body: { scope: "all" } },
    ];
    for (const { search, action, body } of cases) {
      const fetch = routedFetch(fourWords(1));
      const close = await openPage(search);
      await press(action);
      await press("Start");
      await waitFor(() => {
        expect(starts(fetch)).toEqual([{ url: RUN_URL, body }]);
      });
      await settle();
      expect(starts(fetch)).toHaveLength(1);
      close();
    }
  });

  it("Scenario: Cancelled confirmation starts no run", async () => {
    const dialogs = { confirm: vi.fn(() => true), alert: vi.fn(), prompt: vi.fn(() => null) };
    for (const [name, dialog] of Object.entries(dialogs)) vi.stubGlobal(name, dialog);
    const fetch = routedFetch(fourWords(1));
    const scroll = watchScrolling();
    placeOffScreen();
    await openPage();
    await tick("word1");
    const texts = {
      "Translate missing": "Words to translate: 3. Translations to replace: 0.",
      "Translate all": "Words to translate: 4. Translations to replace: 1.",
      "Translate selected": "Words to translate: 1. Translations to replace: 0.",
    };
    // The actions pressed one after the other before "Cancel": the focus goes back to the last one.
    const cases: { pressed: (keyof typeof texts)[]; focused: keyof typeof texts }[] = [
      { pressed: ["Translate all"], focused: "Translate all" },
      { pressed: ["Translate missing"], focused: "Translate missing" },
      { pressed: ["Translate selected"], focused: "Translate selected" },
      { pressed: ["Translate all", "Translate missing"], focused: "Translate missing" },
    ];
    for (const { pressed, focused } of cases) {
      for (const action of pressed) await expectOpens(scroll, action, texts[action]);
      await press("Cancel");
      await waitFor(() => {
        expect(screen.queryByText(/Words to translate:/)).not.toBeInTheDocument();
      });
      expect(screen.queryByRole("button", { name: "Start" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
      await waitFor(() => {
        expect(button(focused)).toHaveFocus();
      });
    }
    await settle();
    expect(starts(fetch)).toEqual([]);
    for (const dialog of Object.values(dialogs)) expect(dialog).not.toHaveBeenCalled();
  });

  it("Scenario: Actions follow the book filter", async () => {
    routedFetch(FULL_FIXTURE);
    await openPage();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Book" }), "Project Hail Mary (271 words)");
    await screen.findByText("Page 1 of 11");
    await press("Translate all");
    expect(await screen.findByText("Words to translate: 271. Translations to replace: 0.")).toBeInTheDocument();
  });

  it("Scenario: Refused start shows the API's message", async () => {
    const refusals = [
      { status: 409, message: TRANSLATION_RUN_MESSAGES.runInProgress },
      { status: 400, message: TRANSLATION_RUN_MESSAGES.noWords },
    ];
    for (const refusal of refusals) {
      const fetch = routedFetch(fourWords(1), refusal);
      const close = await openPage("", { wordsMoved: true });
      await press("Translate missing");
      expect(screen.queryByText(refusal.message)).not.toBeInTheDocument();
      await press("Start");
      expect(await screen.findByText(refusal.message)).toBeInTheDocument();
      expect(starts(fetch)).toHaveLength(1);
      close();
    }
  });
});
