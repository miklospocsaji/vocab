import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UPLOAD_MAX_BYTES } from "@vocab/contracts";
import { App } from "../src/App.tsx";
import { AuthProvider } from "../src/AuthProvider.tsx";
import type { AuthClient, CreateAuthClient } from "../src/auth.ts";
import { addTrajectoryStyles, removeTrajectoryStyles } from "./styles.ts";
import { resetViewport, setPhone } from "./viewport.ts";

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
const T1_PATH = `/trajectories/${T1.id}`;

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

/** Serves one trajectory without words, whose uploads get the answers of `upload`. */
function routedFetch(upload: () => Promise<Response>) {
  const fetch = vi.fn<typeof globalThis.fetch>((input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://localhost");
    const path = url.pathname;
    if (path === "/config.json") return json(CONFIG, 200);
    if (path === "/me") return json({ userId: "u", email: "a@b.co" }, 200);
    if (path === "/health") return json({ status: "ok", database: "ok", commit: "abc" }, 200);
    if (path === `${T1_PATH}/uploads` && init?.method === "POST") return upload();
    if (path === T1_PATH) return json({ trajectory: T1, bookCount: 0, wordCount: 0, lookupCount: 0, books: [] }, 200);
    if (path === `${T1_PATH}/translation-run`) return json({ run: null }, 200);
    if (path === `${T1_PATH}/practice-sets`) return json({ translatedWordCount: 0, sets: [] }, 200);
    return json({ message: `Unexpected request ${path}` }, 404);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const uploadCalls = (fetch: ReturnType<typeof routedFetch>) =>
  fetch.mock.calls.filter(([input, init]) => init?.method === "POST" && typeof input === "string" && input.endsWith("/uploads"));

/** Opens the trajectory's Upload page and waits for its upload; returns the page's `main`. */
async function openPage(): Promise<HTMLElement> {
  render(
    <MemoryRouter initialEntries={[`${T1_PATH}/upload`]}>
      <AuthProvider createClient={(() => makeClient() as unknown as AuthClient) satisfies CreateAuthClient}>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  await screen.findByRole("heading", { level: 1, name: T1.name });
  await screen.findByLabelText("Kindle vocab.db");
  return screen.getByRole("main");
}

function fileOf(size = 10, name = "vocab.db") {
  const f = new File(["x"], name, { type: "application/octet-stream" });
  Object.defineProperty(f, "size", { value: size });
  return f;
}

async function choose(page: HTMLElement, file: File) {
  await userEvent.upload(within(page).getByLabelText("Kindle vocab.db"), file);
}

const uploadButton = (page: HTMLElement) => within(page).getByRole("button", { name: "Upload" });
const press = (page: HTMLElement) => userEvent.click(uploadButton(page));

const counts = (b: number, w: number, l: number, s: number) => ({
  booksAdded: b,
  wordsAdded: w,
  lookupsAdded: l,
  lookupsSkipped: s,
});

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});
afterEach(() => {
  removeTrajectoryStyles();
  resetViewport();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Upload control", () => {
  it("Scenario: Upload page shows the three steps", async () => {
    routedFetch(() => json(counts(0, 0, 0, 0), 200));
    const page = await openPage();
    const steps = within(page).getAllByRole("listitem");
    expect(steps.map((step) => step.textContent)).toEqual([
      "Connect the Kindle to your computer by USB.",
      "Choose vocab.db in its system/vocabulary folder. It can be up to 4 MB.",
      "Only new words are added, so you can upload the same file again.",
    ]);
    // An ordered list, so the order is also announced to a screen reader.
    for (const step of steps) expect(step.parentElement?.tagName).toBe("OL");
  });

  it("Scenario: Upload is disabled until a file is chosen", async () => {
    routedFetch(() => json(counts(0, 0, 0, 0), 200));
    const page = await openPage();
    expect(uploadButton(page)).toBeDisabled();
    await choose(page, fileOf());
    expect(uploadButton(page)).toBeEnabled();
  });

  it("Scenario: Upload in progress disables the button", async () => {
    let resolve: (r: Response) => void = () => undefined;
    const fetch = routedFetch(
      () =>
        new Promise<Response>((res) => {
          resolve = res;
        }),
    );
    const page = await openPage();
    await choose(page, fileOf());
    await press(page);
    expect(await within(page).findByText("Uploading…")).toBeInTheDocument();
    expect(uploadButton(page)).toBeDisabled();
    await waitFor(() => {
      expect(uploadCalls(fetch)).toHaveLength(1);
    });
    resolve(new Response(JSON.stringify(counts(1, 1, 1, 0)), { status: 200 }));
    await waitFor(() => {
      expect(within(page).queryByText("Uploading…")).not.toBeInTheDocument();
    });
    expect(uploadButton(page)).toBeEnabled();
  });

  it("Scenario: Upload result is shown at the trajectory", async () => {
    const fetch = routedFetch(() => json(counts(4, 492, 550, 0), 200));
    const page = await openPage();
    await choose(page, fileOf());
    await press(page);
    expect(await within(page).findByText("Added 4 books, 492 words and 550 lookups.")).toBeInTheDocument();
    expect(within(page).queryByText(/Skipped/)).not.toBeInTheDocument();
    const call = uploadCalls(fetch)[0];
    expect(call?.[0]).toBe(`${API}${T1_PATH}/uploads`);
    expect(new Headers(call?.[1]?.headers).get("authorization")).toBe("Bearer tok-1");
    expect(new Headers(call?.[1]?.headers).get("content-type")).toBe("application/octet-stream");
    expect(call?.[1]?.body).toBeInstanceOf(Blob);
  });

  it("Scenario: Skipped lookups are reported", async () => {
    routedFetch(() => json(counts(1, 2, 3, 12), 200));
    const page = await openPage();
    await choose(page, fileOf());
    await press(page);
    expect(await within(page).findByText("Skipped 12 lookups from books in other languages.")).toBeInTheDocument();
  });

  it("Scenario: Nothing new is reported", async () => {
    routedFetch(() => json(counts(0, 0, 0, 0), 200));
    const page = await openPage();
    await choose(page, fileOf());
    await press(page);
    expect(await within(page).findByText("Nothing new in this file.")).toBeInTheDocument();
  });

  // The test DOM has no layout: this checks the styles that decide the widths and the heights.
  it("Scenario: Upload control fits a phone", async () => {
    const fetch = routedFetch(() => json(counts(4, 492, 550, 12), 200));
    setPhone();
    addTrajectoryStyles();
    const page = await openPage();
    await choose(page, fileOf());
    await press(page);
    await within(page).findByText("Added 4 books, 492 words and 550 lookups.");
    expect(uploadCalls(fetch)).toHaveLength(1);
    for (const el of document.body.querySelectorAll<HTMLElement>("*")) {
      const { width, minWidth } = getComputedStyle(el);
      for (const w of [width, minWidth]) {
        if (w.endsWith("px")) expect(parseFloat(w)).toBeLessThanOrEqual(390);
      }
      expect(el.getAttribute("width") === null || Number(el.getAttribute("width")) <= 390).toBe(true);
    }
    // A file field has a width of its own, which can be more than the page has.
    const field = getComputedStyle(within(page).getByLabelText("Kindle vocab.db"));
    expect([field.width, field.maxWidth]).toContain("100%");
    const controls = [
      ["file field", within(page).getByLabelText("Kindle vocab.db")],
      ["button", uploadButton(page)],
    ] as const;
    for (const [name, el] of controls) {
      expect(el, name).toBeVisible();
      expect(el, name).toBeEnabled();
      const style = getComputedStyle(el);
      expect(style.whiteSpace, name).not.toMatch(/^(nowrap|pre)$/);
      expect(style.pointerEvents, name).not.toBe("none");
      expect(style.display, name).not.toBe("inline");
      expect(style.minHeight, name).toMatch(/^\d+px$/);
      expect(parseFloat(style.minHeight), name).toBeGreaterThanOrEqual(44);
    }
  });
});

describe("Upload errors", () => {
  it("Scenario: Large file is refused in the browser", async () => {
    const fetch = routedFetch(() => json(counts(0, 0, 0, 0), 200));
    const page = await openPage();
    await choose(page, fileOf(UPLOAD_MAX_BYTES + 1));
    await press(page);
    expect(await within(page).findByText("The file is larger than 4 MB")).toBeInTheDocument();
    expect(uploadCalls(fetch)).toHaveLength(0);
  });

  it("Scenario: API's refusal message is shown", async () => {
    routedFetch(() => json({ message: "This vocab.db has no lookups" }, 400));
    const page = await openPage();
    await choose(page, fileOf());
    await press(page);
    expect(await within(page).findByText("This vocab.db has no lookups")).toBeInTheDocument();
  });

  it("Scenario: Failed upload without a usable answer", async () => {
    let n = 0;
    routedFetch(() => {
      n += 1;
      return n === 1 ? Promise.reject(new TypeError("network")) : json({ oops: true }, 502);
    });
    const page = await openPage();
    await choose(page, fileOf());
    await press(page);
    expect(await within(page).findByText("The upload failed. Please try again.")).toBeInTheDocument();
    await choose(page, fileOf(11, "other.db"));
    expect(within(page).queryByText("The upload failed. Please try again.")).not.toBeInTheDocument();
    await press(page);
    expect(await within(page).findByText("The upload failed. Please try again.")).toBeInTheDocument();
  });

  it("Scenario: Another file can be uploaded after an error", async () => {
    let n = 0;
    const fetch = routedFetch(() => {
      n += 1;
      return n === 1 ? json({ message: "This file is not a Kindle vocab.db" }, 400) : json(counts(1, 2, 3, 0), 200);
    });
    const page = await openPage();
    await choose(page, fileOf());
    await press(page);
    expect(await within(page).findByText("This file is not a Kindle vocab.db")).toBeInTheDocument();
    await choose(page, fileOf(20, "second.db"));
    expect(uploadButton(page)).toBeEnabled();
    await press(page);
    expect(await within(page).findByText("Added 1 books, 2 words and 3 lookups.")).toBeInTheDocument();
    expect(within(page).queryByText("This file is not a Kindle vocab.db")).not.toBeInTheDocument();
    expect(uploadCalls(fetch)).toHaveLength(2);
  });
});
