import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
const T2 = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "German reading",
  foreignLanguage: "de",
  ownLanguage: "hu",
  createdAt: "2026-01-02T10:00:00.000Z",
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

function routedFetch(opts: { list: unknown[]; patch?: () => Promise<Response>; del?: () => Promise<Response> }) {
  const fetch = vi.fn<typeof globalThis.fetch>((input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.endsWith("/config.json")) return json(CONFIG, 200);
    if (url.endsWith("/me")) return json({ userId: "u", email: "a@b.co" }, 200);
    if (url.includes("/trajectories/")) {
      if (init?.method === "PATCH") return (opts.patch ?? (() => json({}, 500)))();
      if (init?.method === "DELETE") return (opts.del ?? (() => Promise.resolve(new Response(null, { status: 204 }))))();
    }
    if (url.endsWith("/trajectories")) return json({ trajectories: opts.list }, 200);
    return json({ status: "ok", database: "ok", commit: "abc" }, 200);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function renderIt() {
  render(
    <MemoryRouter>
      <AuthProvider createClient={(() => makeClient() as unknown as AuthClient) satisfies CreateAuthClient}>
        <Gate />
      </AuthProvider>
    </MemoryRouter>,
  );
}

const edits = (fetch: ReturnType<typeof routedFetch>, method: string) =>
  fetch.mock.calls.filter(([, init]) => init?.method === method);

async function rowOf(name: string) {
  const items = await screen.findAllByRole("listitem");
  const row = items.find((li) => li.textContent.includes(name));
  if (row === undefined) throw new Error(`no row ${name}`);
  return row;
}

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Trajectories rename, delete and phone fit", () => {
  it("Scenario: Rename saves the new name", async () => {
    const fetch = routedFetch({ list: [T1, T2], patch: () => json({ ...T2, name: "Krimi" }, 200) });
    renderIt();
    const row = await rowOf("German reading");
    await userEvent.click(within(row).getByRole("button", { name: "Rename" }));
    const input = within(row).getByRole("textbox", { name: "Name" });
    await userEvent.clear(input);
    await userEvent.type(input, "Krimi");
    await userEvent.click(within(row).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Krimi")).toBeInTheDocument();
    expect(screen.queryByText("German reading")).not.toBeInTheDocument();
    expect(within(await rowOf("Krimi")).queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    const patch = edits(fetch, "PATCH");
    expect(patch).toHaveLength(1);
    expect((patch[0]?.[0] as string)).toContain(`/trajectories/${T2.id}`);
    expect(JSON.parse(patch[0]?.[1]?.body as string)).toEqual({ name: "Krimi" });
    expect(new Headers(patch[0]?.[1]?.headers).get("authorization")).toBe("Bearer tok-1");
  });

  it("Scenario: Cancel keeps the old name", async () => {
    const fetch = routedFetch({ list: [T1, T2] });
    renderIt();
    const row = await rowOf("German reading");
    await userEvent.click(within(row).getByRole("button", { name: "Rename" }));
    const input = within(row).getByRole("textbox", { name: "Name" });
    await userEvent.clear(input);
    await userEvent.type(input, "Something else");
    await userEvent.click(within(row).getByRole("button", { name: "Cancel" }));
    expect(await screen.findByText("German reading")).toBeInTheDocument();
    expect(screen.queryByText("Something else")).not.toBeInTheDocument();
    expect(edits(fetch, "PATCH")).toHaveLength(0);
  });

  it("Scenario: Refused rename keeps the field open", async () => {
    routedFetch({
      list: [T1, T2],
      patch: () => json({ message: "You already have a trajectory named Krimi" }, 409),
    });
    renderIt();
    const row = await rowOf("German reading");
    await userEvent.click(within(row).getByRole("button", { name: "Rename" }));
    const input = within(row).getByRole("textbox", { name: "Name" });
    await userEvent.clear(input);
    await userEvent.type(input, "Krimi");
    await userEvent.click(within(row).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(screen.getByText("You already have a trajectory named Krimi")).toBeInTheDocument();
    });
    expect(within(row).getByRole("textbox", { name: "Name" })).toBeInTheDocument();
  });

  it("Scenario: Delete asks for confirmation", async () => {
    const fetch = routedFetch({ list: [T1, T2] });
    const confirm = vi.fn(() => {
      expect(edits(fetch, "DELETE")).toHaveLength(0);
      return false;
    });
    vi.stubGlobal("confirm", confirm);
    renderIt();
    const row = await rowOf("English → Hungarian");
    await userEvent.click(within(row).getByRole("button", { name: "Delete" }));
    expect(confirm).toHaveBeenCalledWith("Delete trajectory English → Hungarian?");
  });

  it("Scenario: Confirmed delete removes the trajectory from the list", async () => {
    const fetch = routedFetch({ list: [T1, T2] });
    vi.stubGlobal("confirm", vi.fn(() => true));
    renderIt();
    const row = await rowOf("German reading");
    await userEvent.click(within(row).getByRole("button", { name: "Delete" }));
    await waitFor(() => {
      expect(screen.queryByText("German reading")).not.toBeInTheDocument();
    });
    expect(screen.getByRole("link", { name: "English → Hungarian" })).toBeInTheDocument();
    const del = edits(fetch, "DELETE");
    expect(del).toHaveLength(1);
    expect((del[0]?.[0] as string)).toContain(`/trajectories/${T2.id}`);
    expect(new Headers(del[0]?.[1]?.headers).get("authorization")).toBe("Bearer tok-1");
  });

  it("Scenario: Declined delete keeps the trajectory", async () => {
    const fetch = routedFetch({ list: [T1, T2] });
    vi.stubGlobal("confirm", vi.fn(() => false));
    renderIt();
    const row = await rowOf("German reading");
    await userEvent.click(within(row).getByRole("button", { name: "Delete" }));
    expect(edits(fetch, "DELETE")).toHaveLength(0);
    expect(screen.getByText("German reading")).toBeInTheDocument();
  });

  it("Scenario: Trajectory screen fits a phone", async () => {
    routedFetch({ list: [T1, T2] });
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 844);
    renderIt();
    await rowOf("German reading");
    const row = await rowOf("German reading");
    // Rename and Delete exist on every row
    expect(within(row).getByRole("button", { name: "Rename" })).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Delete" })).toBeInTheDocument();
    for (const el of document.body.querySelectorAll<HTMLElement>("*")) {
      for (const w of [el.style.width, el.style.minWidth]) {
        if (w.endsWith("px")) expect(parseFloat(w)).toBeLessThanOrEqual(390);
      }
      expect(el.getAttribute("width") === null || Number(el.getAttribute("width")) <= 390).toBe(true);
    }
    // Until the list loses its upload, each row has an "Upload" button that is disabled without a
    // file: choose one, so the loop below can assert that every control is enabled.
    for (const field of screen.queryAllByLabelText("Kindle vocab.db")) {
      await userEvent.upload(field, new File([new Uint8Array([1])], "vocab.db"));
    }
    const controls = [
      ...document.body.querySelectorAll<HTMLElement>("select, input, button"),
    ];
    expect(controls.length).toBeGreaterThanOrEqual(7);
    for (const el of controls) {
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
