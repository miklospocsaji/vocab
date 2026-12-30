import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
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
  name: "English reading",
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

const EMPTY_TEXT =
  "No trajectories yet. Create one for each language you read in, then upload your Kindle's words into it.";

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

/** Shows the router's current address, which a `MemoryRouter` keeps to itself. */
function Address(): ReactNode {
  return <output data-testid="address">{useLocation().pathname}</output>;
}

const json = (body: unknown, status: number) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

function routedFetch(opts: {
  /** The trajectories of the list, or its whole answer. */
  list: unknown[] | (() => Promise<Response>);
  post?: () => Promise<Response>;
}) {
  const fetch = vi.fn<typeof globalThis.fetch>((input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(url, "http://localhost").pathname;
    if (path === "/config.json") return json(CONFIG, 200);
    if (path === "/me") return json({ userId: "u", email: "a@b.co" }, 200);
    if (path === "/health") return json({ status: "ok", database: "ok", commit: "abc" }, 200);
    if (path === "/trajectories") {
      if (init?.method === "POST") return (opts.post ?? (() => json({}, 500)))();
      return typeof opts.list === "function" ? opts.list() : json({ trajectories: opts.list }, 200);
    }
    const opened = [T1, T2].find((t) => path === `/trajectories/${t.id}`);
    if (opened !== undefined) {
      return json({ trajectory: opened, bookCount: 0, wordCount: 0, lookupCount: 0, books: [] }, 200);
    }
    return json({ message: `Unexpected request ${path}` }, 404);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function renderIt(page: ReactNode = <Gate />) {
  render(
    <MemoryRouter>
      <AuthProvider createClient={(() => makeClient() as unknown as AuthClient) satisfies CreateAuthClient}>
        {page}
      </AuthProvider>
    </MemoryRouter>,
  );
}

/** The form under the "New trajectory" heading. */
function newTrajectoryForm(): HTMLElement {
  const form = screen.getByRole("heading", { name: "New trajectory" }).closest("form");
  if (form === null) throw new Error('"New trajectory" is not in a form');
  return form;
}

/** The number of columns that `design.css` gives this element on a screen of this width. */
function columnsAt(el: Element, width: number): number {
  const style = document.createElement("style");
  style.textContent = readFileSync(join(import.meta.dirname, "../src/design.css"), "utf8");
  document.head.append(style);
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
  read(style.sheet?.cssRules ?? []);
  style.remove();
  return columns === "" ? 1 : (columns.match(/minmax\([^)]*\)/g) ?? []).length;
}

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Trajectories", () => {
  it("Scenario: Signed-in user sees their trajectories", async () => {
    routedFetch({ list: [T1, T2] });
    renderIt();
    expect(await screen.findByRole("heading", { name: "Trajectories" })).toBeInTheDocument();
    const items = await screen.findAllByRole("listitem");
    expect(items).toHaveLength(2);
    for (const [index, t, languages] of [
      [0, T1, "English → Hungarian"],
      [1, T2, "German → Hungarian"],
    ] as const) {
      const row = within(items[index] as HTMLElement);
      expect(row.getByRole("link", { name: t.name })).toHaveAttribute("href", `/trajectories/${t.id}`);
      expect(row.getByText(languages)).toBeInTheDocument();
      // Where it leads is checked in "Upload in a row opens the trajectory's page".
      expect(row.getByRole("link", { name: "Upload" })).toBeInTheDocument();
      expect(row.getByRole("button", { name: "Rename" })).toBeInTheDocument();
      expect(row.getByRole("button", { name: "Delete" })).toBeInTheDocument();
    }
  });

  it("Scenario: Upload in a row opens the trajectory's page", async () => {
    routedFetch({ list: [T1, T2] });
    renderIt(
      <>
        <App />
        <Address />
      </>,
    );
    const row = (await screen.findByRole("link", { name: T2.name })).closest("li");
    expect(row).not.toBeNull();
    await userEvent.click(within(row as HTMLElement).getByRole("link", { name: "Upload" }));
    expect(await screen.findByRole("heading", { level: 1, name: T2.name })).toBeInTheDocument();
    expect(screen.getByTestId("address")).toHaveTextContent(new RegExp(`^/trajectories/${T2.id}/upload$`));
    expect(screen.getByLabelText("Kindle vocab.db")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload" })).toBeInTheDocument();
  });

  it("Scenario: List has no file field", async () => {
    routedFetch({ list: [T1, T2] });
    renderIt();
    expect(await screen.findAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryAllByLabelText("Kindle vocab.db")).toHaveLength(0);
    expect(document.querySelectorAll('input[type="file"]')).toHaveLength(0);
  });

  it("Scenario: Empty list shows a message", async () => {
    routedFetch({ list: [] });
    renderIt();
    expect(await screen.findByText(EMPTY_TEXT)).toBeInTheDocument();
    const form = within(newTrajectoryForm());
    expect(form.getByRole("combobox", { name: "Foreign language" })).toBeInTheDocument();
    expect(form.getByRole("combobox", { name: "Your language" })).toBeInTheDocument();
    expect(form.getByRole("textbox", { name: "Name" })).toBeInTheDocument();
    expect(form.getByRole("button", { name: "Create" })).toBeInTheDocument();
  });

  it("Scenario: Failed list request shows its message", async () => {
    routedFetch({ list: () => json({ message: "The database is starting, try again" }, 503) });
    renderIt();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("The database is starting, try again");
    expect(screen.queryByText(/No trajectories yet/)).not.toBeInTheDocument();
  });

  it("Scenario: Own language defaults to Hungarian", async () => {
    routedFetch({ list: [] });
    renderIt();
    const select = await screen.findByLabelText("Your language");
    expect(within(select).getByRole("option", { name: "Hungarian", selected: true })).toBeInTheDocument();
  });

  it("Scenario: Created trajectory appears without a reload", async () => {
    const fetch = routedFetch({ list: [T1], post: () => json(T2, 201) });
    renderIt();
    await screen.findByRole("link", { name: T1.name });
    expect(screen.queryByText(T2.name)).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Foreign language"), "de");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByRole("link", { name: T2.name })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    const post = fetch.mock.calls.find(([, init]) => init?.method === "POST");
    expect(post).toBeDefined();
    const body = JSON.parse(post?.[1]?.body as string) as Record<string, unknown>;
    expect(body).toEqual({ foreignLanguage: "de", ownLanguage: "hu" });
    expect(new Headers(post?.[1]?.headers).get("authorization")).toBe("Bearer tok-1");
  });

  it("Scenario: Created trajectory appears without a reload (first one)", async () => {
    routedFetch({ list: [], post: () => json(T2, 201) });
    renderIt();
    await screen.findByText(EMPTY_TEXT);
    await userEvent.selectOptions(screen.getByLabelText("Foreign language"), "de");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByRole("link", { name: T2.name })).toBeInTheDocument();
    expect(screen.queryByText(/No trajectories yet/)).not.toBeInTheDocument();
  });

  it("Scenario: Refused create shows the API's message (409)", async () => {
    const message = "You already have a trajectory named Books";
    routedFetch({ list: [T1], post: () => json({ message }, 409) });
    renderIt();
    await screen.findByRole("link", { name: T1.name });
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  it("Scenario: Refused create shows the API's message (400)", async () => {
    const message = "The two languages must be different";
    routedFetch({ list: [T1], post: () => json({ message }, 400) });
    renderIt();
    await screen.findByRole("link", { name: T1.name });
    await userEvent.selectOptions(screen.getByLabelText("Foreign language"), "hu");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  // The test DOM has no layout: this checks that the list and then the form are the two children of
  // an element that `design.css` gives two columns at 1280px, and one on a phone.
  it("Scenario: New trajectory form is beside the list on a wide screen", async () => {
    routedFetch({ list: [T1, T2] });
    renderIt();
    await screen.findByRole("link", { name: T2.name });
    const form = newTrajectoryForm();
    const columns = form.parentElement as HTMLElement;
    expect(columns.children).toHaveLength(2);
    expect(columns.children[0]).toContainElement(screen.getByRole("list"));
    expect(columns.children[1]).toBe(form);
    expect(columnsAt(columns, 1280)).toBe(2);
    expect(columnsAt(columns, 390)).toBe(1);
  });
});
