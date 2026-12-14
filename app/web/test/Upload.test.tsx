import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UPLOAD_MAX_BYTES } from "@vocab/contracts";
import { AuthProvider, useAuth } from "../src/AuthProvider.tsx";
import type { AuthClient, CreateAuthClient } from "../src/auth.ts";
import { Trajectories } from "../src/Trajectories.tsx";

const API = "https://api.example.invalid";
const CONFIG = {
  issuerUrl: "https://cognito-idp.eu-central-1.amazonaws.com/pool-1",
  clientId: "client-1",
  cognitoDomain: "vocab-test.auth.eu-central-1.amazoncognito.com",
};

const T1 = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "English → Hungarian",
  foreignLanguage: "en",
  ownLanguage: "hu",
  createdAt: "2026-01-01T10:00:00.000Z",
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

function Gate(): ReactNode {
  const auth = useAuth();
  return auth.state === "signed-in" ? <Trajectories /> : null;
}

const json = (body: unknown, status: number) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

function routedFetch(upload: () => Promise<Response>) {
  const fetch = vi.fn<typeof globalThis.fetch>((input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.endsWith("/config.json")) return json(CONFIG, 200);
    if (url.endsWith("/me")) return json({ userId: "u", email: "a@b.co" }, 200);
    if (url.endsWith("/uploads") && init?.method === "POST") return upload();
    if (url.endsWith("/trajectories")) return json({ trajectories: [T1] }, 200);
    return json({ status: "ok", database: "ok", commit: "abc" }, 200);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function renderIt() {
  render(
    <AuthProvider createClient={(() => makeClient() as unknown as AuthClient) satisfies CreateAuthClient}>
      <Gate />
    </AuthProvider>,
  );
}

const uploadCalls = (fetch: ReturnType<typeof routedFetch>) =>
  fetch.mock.calls.filter(([input, init]) => init?.method === "POST" && typeof input === "string" && input.endsWith("/uploads"));

async function row() {
  const items = await screen.findAllByRole("listitem");
  const r = items.find((li) => li.textContent.includes("English"));
  if (r === undefined) throw new Error("no row");
  return r;
}

function fileOf(size = 10, name = "vocab.db") {
  const f = new File(["x"], name, { type: "application/octet-stream" });
  Object.defineProperty(f, "size", { value: size });
  return f;
}

async function choose(r: HTMLElement, file: File) {
  await userEvent.upload(within(r).getByLabelText("Kindle vocab.db"), file);
}

const press = (r: HTMLElement) => userEvent.click(within(r).getByRole("button", { name: "Upload" }));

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
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Upload control", () => {
  it("Scenario: Upload is disabled until a file is chosen", async () => {
    routedFetch(() => json(counts(0, 0, 0, 0), 200));
    renderIt();
    const r = await row();
    expect(within(r).getByRole("button", { name: "Upload" })).toBeDisabled();
    await choose(r, fileOf());
    expect(within(r).getByRole("button", { name: "Upload" })).toBeEnabled();
  });

  it("Scenario: Upload in progress disables the button", async () => {
    let resolve: (r: Response) => void = () => undefined;
    const fetch = routedFetch(
      () =>
        new Promise<Response>((res) => {
          resolve = res;
        }),
    );
    renderIt();
    const r = await row();
    await choose(r, fileOf());
    await press(r);
    await waitFor(() => {
      expect(within(r).getByText("Uploading…")).toBeInTheDocument();
    });
    expect(within(r).getByRole("button", { name: "Upload" })).toBeDisabled();
    expect(uploadCalls(fetch)).toHaveLength(1);
    resolve(new Response(JSON.stringify(counts(1, 1, 1, 0)), { status: 200 }));
    await waitFor(() => {
      expect(within(r).queryByText("Uploading…")).not.toBeInTheDocument();
    });
  });

  it("Scenario: Upload result is shown at the trajectory", async () => {
    const fetch = routedFetch(() => json(counts(4, 492, 550, 0), 200));
    renderIt();
    const r = await row();
    await choose(r, fileOf());
    await press(r);
    expect(await within(r).findByText("Added 4 books, 492 words and 550 lookups.")).toBeInTheDocument();
    expect(within(r).queryByText(/Skipped/)).not.toBeInTheDocument();
    const call = uploadCalls(fetch)[0];
    expect(call?.[0]).toBe(`${API}/trajectories/${T1.id}/uploads`);
    expect(new Headers(call?.[1]?.headers).get("authorization")).toBe("Bearer tok-1");
    expect(new Headers(call?.[1]?.headers).get("content-type")).toBe("application/octet-stream");
    expect(call?.[1]?.body).toBeInstanceOf(Blob);
  });

  it("Scenario: Skipped lookups are reported", async () => {
    routedFetch(() => json(counts(1, 2, 3, 12), 200));
    renderIt();
    const r = await row();
    await choose(r, fileOf());
    await press(r);
    expect(await within(r).findByText("Skipped 12 lookups from books in other languages.")).toBeInTheDocument();
  });

  it("Scenario: Nothing new is reported", async () => {
    routedFetch(() => json(counts(0, 0, 0, 0), 200));
    renderIt();
    const r = await row();
    await choose(r, fileOf());
    await press(r);
    expect(await within(r).findByText("Nothing new in this file.")).toBeInTheDocument();
  });

  it("Scenario: Upload control fits a phone", async () => {
    const fetch = routedFetch(() => json(counts(4, 492, 550, 12), 200));
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 844);
    const phoneMatch = (query: string) => {
      const max = /max-width:\s*(\d+)px/.exec(query);
      const min = /min-width:\s*(\d+)px/.exec(query);
      return (max === null || 390 <= Number(max[1])) && (min === null || 390 >= Number(min[1]));
    };
    vi.stubGlobal(
      "matchMedia",
      (query: string) =>
        ({
          matches: phoneMatch(query),
          media: query,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
          addListener: () => undefined,
          removeListener: () => undefined,
          dispatchEvent: () => false,
          onchange: null,
        }) as unknown as MediaQueryList,
    );
    window.matchMedia = globalThis.matchMedia;
    renderIt();
    const r = await row();
    await choose(r, fileOf());
    await press(r);
    await within(r).findByText("Added 4 books, 492 words and 550 lookups.");
    expect(uploadCalls(fetch)).toHaveLength(1);
    const field = within(r).getByLabelText("Kindle vocab.db");
    expect(field).toBeInTheDocument();
    for (const el of document.body.querySelectorAll<HTMLElement>("*")) {
      for (const w of [el.style.width, el.style.minWidth]) {
        if (w.endsWith("px")) expect(parseFloat(w)).toBeLessThanOrEqual(390);
      }
      expect(el.getAttribute("width") === null || Number(el.getAttribute("width")) <= 390).toBe(true);
    }
    const controls = [...r.querySelectorAll<HTMLElement>("input, button")];
    const upload = within(r).getByRole("button", { name: "Upload" });
    expect(controls).toContain(upload);
    expect(controls).toContain(field);
    for (const el of [field, upload]) {
      expect(el).toBeEnabled();
      let taps = 0;
      el.addEventListener("pointerdown", () => {
        taps += 1;
      });
      el.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      expect(taps).toBe(1);
    }
  });
});

describe("Upload errors", () => {
  it("Scenario: Large file is refused in the browser", async () => {
    const fetch = routedFetch(() => json(counts(0, 0, 0, 0), 200));
    renderIt();
    const r = await row();
    await choose(r, fileOf(UPLOAD_MAX_BYTES + 1));
    await press(r);
    expect(await within(r).findByText("The file is larger than 4 MB")).toBeInTheDocument();
    expect(uploadCalls(fetch)).toHaveLength(0);
  });

  it("Scenario: API's refusal message is shown", async () => {
    routedFetch(() => json({ message: "This vocab.db has no lookups" }, 400));
    renderIt();
    const r = await row();
    await choose(r, fileOf());
    await press(r);
    expect(await within(r).findByText("This vocab.db has no lookups")).toBeInTheDocument();
  });

  it("Scenario: Failed upload without a usable answer", async () => {
    let n = 0;
    routedFetch(() => {
      n += 1;
      return n === 1 ? Promise.reject(new TypeError("network")) : json({ oops: true }, 502);
    });
    renderIt();
    const r = await row();
    await choose(r, fileOf());
    await press(r);
    expect(await within(r).findByText("The upload failed. Please try again.")).toBeInTheDocument();
    await choose(r, fileOf(11, "other.db"));
    expect(within(r).queryByText("The upload failed. Please try again.")).not.toBeInTheDocument();
    await press(r);
    expect(await within(r).findByText("The upload failed. Please try again.")).toBeInTheDocument();
  });

  it("Scenario: Another file can be uploaded after an error", async () => {
    let n = 0;
    const fetch = routedFetch(() => {
      n += 1;
      return n === 1 ? json({ message: "This file is not a Kindle vocab.db" }, 400) : json(counts(1, 2, 3, 0), 200);
    });
    renderIt();
    const r = await row();
    await choose(r, fileOf());
    await press(r);
    expect(await within(r).findByText("This file is not a Kindle vocab.db")).toBeInTheDocument();
    await choose(r, fileOf(20, "second.db"));
    expect(within(r).getByRole("button", { name: "Upload" })).toBeEnabled();
    await press(r);
    expect(await within(r).findByText("Added 1 books, 2 words and 3 lookups.")).toBeInTheDocument();
    expect(within(r).queryByText("This file is not a Kindle vocab.db")).not.toBeInTheDocument();
    expect(uploadCalls(fetch)).toHaveLength(2);
  });
});
