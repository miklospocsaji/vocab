import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, render, screen, waitFor, within } from "@testing-library/react";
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
const LONG = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "Donaudampfschifffahrtsgesellschaftskapitaensmuetzenknopfloch",
  foreignLanguage: "de",
  ownLanguage: "en",
  createdAt: "2026-01-03T10:00:00.000Z",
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

const question = (name: string) => `Delete trajectory ${name}? Its words, translations and practice go with it.`;

/** The open confirmation of a deletion in this row, if any. */
const confirmationIn = (row: HTMLElement) => within(row).queryByRole("group", { name: "Confirm the deletion" });

/** Presses "Delete" in this row and returns the confirmation that opens. */
async function pressDelete(row: HTMLElement): Promise<HTMLElement> {
  await userEvent.click(within(row).getByRole("button", { name: "Delete" }));
  return within(row).getByRole("group", { name: "Confirm the deletion" });
}

/** Gives a request that should not be sent the time to be sent. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

/** Puts the stylesheets of the built page into the document, in the order of `main.tsx`. */
function applyStyles() {
  for (const file of ["design.css", "Trajectories.css"]) {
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

/** The `grid-template-columns` that the applied stylesheets give this element on a screen of this width. */
function columnsAt(el: Element, width: number): string {
  let columns = "";
  const read = (rules: Iterable<CSSRule>) => {
    for (const rule of rules) {
      if (rule instanceof CSSMediaRule) {
        const from = /^\(min-width:\s*(\d+)px\)$/.exec(rule.media.mediaText)?.[1];
        if (from !== undefined && width >= Number(from)) read(rule.cssRules);
      } else if (rule instanceof CSSStyleRule && el.matches(rule.selectorText)) {
        columns = rule.style.getPropertyValue("grid-template-columns") || columns;
      }
    }
  };
  for (const sheet of document.styleSheets) read(sheet.cssRules);
  return columns;
}

/** The browser's own dialogs, which the test DOM does not have. */
const dialogs = { confirm: vi.fn(() => false), alert: vi.fn(), prompt: vi.fn(() => null) };

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
  for (const [name, dialog] of Object.entries(dialogs)) {
    dialog.mockClear();
    vi.stubGlobal(name, dialog);
  }
});
afterEach(() => {
  for (const style of document.head.querySelectorAll("style[data-test]")) style.remove();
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
    expect(input).toHaveValue("German reading");
    expect(input).toHaveFocus();
    await userEvent.clear(input);
    await userEvent.type(input, "Krimi");
    await userEvent.click(within(row).getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("link", { name: "Krimi" })).toBeInTheDocument();
    expect(screen.queryByText("German reading")).not.toBeInTheDocument();
    expect(within(await rowOf("Krimi")).queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    const patch = edits(fetch, "PATCH");
    expect(patch).toHaveLength(1);
    expect((patch[0]?.[0] as string)).toContain(`/trajectories/${T2.id}`);
    expect(JSON.parse(patch[0]?.[1]?.body as string)).toEqual({ name: "Krimi" });
    expect(new Headers(patch[0]?.[1]?.headers).get("authorization")).toBe("Bearer tok-1");
  });

  it("Scenario: Save puts the focus back on Rename", async () => {
    routedFetch({ list: [T1, T2], patch: () => json({ ...T2, name: "Krimi" }, 200) });
    renderIt();
    const row = await rowOf("German reading");
    await userEvent.click(within(row).getByRole("button", { name: "Rename" }));
    const input = within(row).getByRole("textbox", { name: "Name" });
    await userEvent.clear(input);
    await userEvent.type(input, "Krimi");
    await userEvent.click(within(row).getByRole("button", { name: "Save" }));
    await screen.findByRole("link", { name: "Krimi" });
    const renamed = await rowOf("Krimi");
    await waitFor(() => {
      expect(within(renamed).getByRole("button", { name: "Rename" })).toHaveFocus();
    });
  });

  it("Scenario: Save puts the focus back on Rename (after a refused name)", async () => {
    const message = "You already have a trajectory named Krimi";
    let sent = 0;
    routedFetch({
      list: [T1, T2],
      patch: () => (sent++ === 0 ? json({ message }, 409) : json({ ...T2, name: "Krimi 2" }, 200)),
    });
    renderIt();
    const row = await rowOf("German reading");
    await userEvent.click(within(row).getByRole("button", { name: "Rename" }));
    const input = within(row).getByRole("textbox", { name: "Name" });
    await userEvent.clear(input);
    await userEvent.type(input, "Krimi{Enter}");
    expect((await within(row).findByRole("alert")).textContent).toBe(message);
    // The form is still open, so the focus stays in it.
    expect(input).toHaveFocus();

    await userEvent.type(input, " 2{Enter}");
    await screen.findByRole("link", { name: "Krimi 2" });
    const renamed = await rowOf("Krimi 2");
    await waitFor(() => {
      expect(within(renamed).getByRole("button", { name: "Rename" })).toHaveFocus();
    });
  });

  it("Scenario: Cancel puts the focus back on Rename", async () => {
    routedFetch({ list: [T1, T2] });
    renderIt();
    const row = await rowOf("German reading");
    // Only closing the form moves the focus, not the list's appearing.
    expect(document.body).toHaveFocus();
    await userEvent.click(within(row).getByRole("button", { name: "Rename" }));
    expect(within(row).getByRole("textbox", { name: "Name" })).toHaveFocus();
    await userEvent.click(within(row).getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(within(row).getByRole("button", { name: "Rename" })).toHaveFocus();
    });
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
    renderIt();
    const row = await rowOf("English → Hungarian");
    const other = await rowOf("German reading");
    expect(confirmationIn(row)).not.toBeInTheDocument();

    const confirmation = await pressDelete(row);
    expect(confirmation).toHaveTextContent(question("English → Hungarian"));
    const yes = within(confirmation).getByRole("button", { name: "Yes, delete" });
    expect(yes).toBeEnabled();
    expect(within(confirmation).getByRole("button", { name: "Cancel" })).toBeEnabled();
    // Enter pressed twice on "Delete" must not delete.
    expect(yes).not.toHaveFocus();

    // Below that row's own line, which stays, and at no other row.
    for (const above of [
      within(row).getByRole("link", { name: "English → Hungarian" }),
      within(row).getByRole("button", { name: "Delete" }),
    ]) {
      expect(above.compareDocumentPosition(confirmation)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    }
    expect(confirmationIn(other)).not.toBeInTheDocument();

    await settle();
    for (const dialog of Object.values(dialogs)) expect(dialog).not.toHaveBeenCalled();
    expect(edits(fetch, "DELETE")).toHaveLength(0);
  });

  it("Scenario: Confirmed delete removes the trajectory from the list", async () => {
    let answer: (response: Response) => void = () => undefined;
    const fetch = routedFetch({
      list: [T1, T2],
      del: () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    });
    renderIt();
    const row = await rowOf("German reading");
    const heading = screen.getByRole("heading", { name: "Trajectories" });
    const confirmation = await pressDelete(row);
    // A second press while the deletion runs sends no second request.
    await userEvent.dblClick(within(confirmation).getByRole("button", { name: "Yes, delete" }));
    await settle();
    const del = edits(fetch, "DELETE");
    expect(del).toHaveLength(1);
    expect((del[0]?.[0] as string)).toContain(`/trajectories/${T2.id}`);
    expect(new Headers(del[0]?.[1]?.headers).get("authorization")).toBe("Bearer tok-1");
    expect(within(row).getByRole("link", { name: "German reading" })).toBeInTheDocument();
    for (const button of within(row).getAllByRole("button")) expect(button).toBeDisabled();

    answer(new Response(null, { status: 204 }));
    await waitFor(() => {
      expect(screen.queryByText(/German reading/)).not.toBeInTheDocument();
    });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "English → Hungarian" })).toBeInTheDocument();
    expect(heading).toBeInTheDocument();
  });

  it("Scenario: Declined delete keeps the trajectory", async () => {
    const fetch = routedFetch({ list: [T1, T2] });
    renderIt();
    const row = await rowOf("German reading");
    const confirmation = await pressDelete(row);
    await userEvent.click(within(confirmation).getByRole("button", { name: "Cancel" }));
    expect(confirmationIn(row)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Yes, delete" })).not.toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Delete" })).toHaveFocus();
    await settle();
    expect(edits(fetch, "DELETE")).toHaveLength(0);
    expect(within(row).getByRole("link", { name: "German reading" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("Scenario: Failed delete shows the message and keeps the trajectory", async () => {
    const messages = ["The database is starting, try again", "No trajectory with this id"];
    let sent = 0;
    const fetch = routedFetch({
      list: [T1, T2],
      del: () => json({ message: messages[sent++] }, sent === 1 ? 503 : 404),
    });
    renderIt();
    const row = await rowOf("German reading");
    await pressDelete(row);

    // The confirmation stays, so the user can try again.
    for (const [index, message] of messages.entries()) {
      await userEvent.click(within(row).getByRole("button", { name: "Yes, delete" }));
      await waitFor(() => {
        expect(within(row).getByRole("alert").textContent).toBe(message);
      });
      expect(edits(fetch, "DELETE")).toHaveLength(index + 1);
      expect(within(row).getByRole("link", { name: "German reading" })).toBeInTheDocument();
      expect(confirmationIn(row)).toBeInTheDocument();
      for (const button of within(row).getAllByRole("button")) expect(button).toBeEnabled();
    }

    // Or give up, which also takes the message away.
    await userEvent.click(within(row).getByRole("button", { name: "Cancel" }));
    expect(confirmationIn(row)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(within(row).getByRole("link", { name: "German reading" })).toBeInTheDocument();
  });

  // The test DOM has no layout: this checks the computed styles, with the page's real stylesheets.
  it("Scenario: Trajectory screen fits a phone", async () => {
    expect(LONG.name).toMatch(/^\S{60}$/);
    routedFetch({ list: [T1, T2, LONG] });
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 844);
    renderIt();
    const renamed = await rowOf("German reading");
    await userEvent.click(within(renamed).getByRole("button", { name: "Rename" }));
    const deleted = await rowOf(LONG.name);
    const confirmation = await pressDelete(deleted);
    expect(confirmation).toHaveTextContent(question(LONG.name));

    const form = screen.getByRole("heading", { name: "New trajectory" }).closest("form") as HTMLElement;
    const controls = [
      ...within(await rowOf(T1.name)).getAllByRole("link"),
      ...within(await rowOf(T1.name)).getAllByRole("button"),
      within(renamed).getByRole("textbox", { name: "Name" }),
      within(renamed).getByRole("button", { name: "Save" }),
      within(renamed).getByRole("button", { name: "Cancel" }),
      ...within(deleted).getAllByRole("link"),
      ...within(deleted).getAllByRole("button"),
      ...within(form).getAllByRole("combobox"),
      within(form).getByRole("textbox", { name: "Name" }),
      within(form).getByRole("button", { name: "Create" }),
    ];
    // Two links and two buttons in a row, two more buttons in the confirmation, three controls in the
    // rename form and four in the "New trajectory" form: every control there is.
    expect(controls).toHaveLength(17);
    expect(document.body.querySelectorAll("a, button, select, input, textarea, summary")).toHaveLength(17);

    const list = screen.getByRole("list");
    const longName = within(deleted).getByRole("link", { name: LONG.name });
    applyStyles();

    for (const el of document.body.querySelectorAll<HTMLElement>("*")) {
      const style = getComputedStyle(el);
      for (const width of [style.width, style.minWidth]) {
        if (width.endsWith("px")) expect(parseFloat(width), el.className).toBeLessThanOrEqual(390);
      }
      expect(style.whiteSpace, el.className).not.toMatch(/nowrap|^pre$/);
    }
    expect(wrapsAnywhere(longName)).toBe(true);
    expect(wrapsAnywhere(confirmation)).toBe(true);

    // The form comes after the list, in one column.
    expect(list.compareDocumentPosition(form)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(columnsAt(form.parentElement as HTMLElement, 1280)).not.toBe("");
    expect(columnsAt(form.parentElement as HTMLElement, 390)).toBe("");

    for (const control of controls) {
      const style = getComputedStyle(control);
      const name = `${control.tagName} ${control.textContent}`;
      expect(parseFloat(style.minHeight), name).toBeGreaterThanOrEqual(44);
      // A minimum height has no effect on an inline element, which a link is by default.
      expect(style.display, name).not.toBe("inline");
      expect(style.pointerEvents, name).not.toBe("none");
      expect(control, name).toBeVisible();
      expect(control, name).toBeEnabled();
    }
  });
});
