import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { AuthProvider } from "../src/AuthProvider.tsx";
import { SignInPage } from "../src/SignInPage.tsx";
import type { CreateAuthClient } from "../src/auth.ts";

const API = "https://api.example.invalid";
const CONFIG = {
  issuerUrl: "https://cognito-idp.eu-central-1.amazonaws.com/pool-1",
  clientId: "client-1",
  cognitoDomain: "vocab-test.auth.eu-central-1.amazoncognito.com",
};
const TRAJECTORY_ID = "0b0a4a8e-1c5f-4d58-9d0b-0a51c1a7f001";
const SESSION_ID = "0b0a4a8e-1c5f-4d58-9d0b-0a51c1a7f002";

const SENTENCE = "His meticulous paperwork and notes were arrayed in front of him.";
const PURPOSE = "Practise the words you looked up on your Kindle.";
const UNAVAILABLE = "Sign-in is not available right now.";

const json = (body: unknown, status: number) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

/** Answers /config.json with `config`, GET /health with a healthy answer, and nothing else. */
function routedFetch(config: () => Promise<Response> = () => json(CONFIG, 200)) {
  const fetch = vi.fn<typeof globalThis.fetch>((input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.endsWith("/config.json")) return config();
    if (url === `${API}/health`) return json({ status: "ok", database: "ok", commit: "3a0ec98f12d4b7e6a9c0" }, 200);
    return json({ message: `Unexpected request ${url}` }, 404);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

/** An OIDC client without a session. */
function makeClient() {
  return {
    getUser: vi.fn(() => Promise.resolve(null)),
    signinRedirect: vi.fn(() => Promise.resolve()),
    signinCallback: vi.fn(() => Promise.resolve(undefined)),
    signinSilent: vi.fn(() => Promise.resolve(null)),
    signoutRedirect: vi.fn(() => Promise.resolve()),
    removeUser: vi.fn(() => Promise.resolve()),
    events: { addSilentRenewError: vi.fn(() => () => undefined) },
  };
}

const creator = (client: ReturnType<typeof makeClient>) => (() => client) as unknown as CreateAuthClient;

function renderAppAt(address: string) {
  return render(
    <MemoryRouter initialEntries={[address]}>
      <AuthProvider createClient={creator(makeClient())}>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

/** The page on its own, as `App` renders it once the API has answered. */
function renderPage(client = makeClient()) {
  return render(
    <MemoryRouter>
      <AuthProvider createClient={creator(client)}>
        <SignInPage health={{ database: "ok" }} />
      </AuthProvider>
    </MemoryRouter>,
  );
}

const signIn = () => screen.getByRole("button", { name: "Sign in" });

/** Waits until the session check is over and nobody is signed in. */
async function signedOut() {
  await waitFor(() => {
    expect(signIn()).toBeEnabled();
  });
}

/** Puts the stylesheets of the built page into the document, in the order of `main.tsx`. */
function applyStyles() {
  for (const file of ["design.css", "SignInPage.css"]) {
    const style = document.createElement("style");
    style.dataset["test"] = file;
    style.textContent = readFileSync(join(import.meta.dirname, "../src", file), "utf8");
    document.head.append(style);
  }
}

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", API);
});

afterEach(() => {
  for (const style of document.head.querySelectorAll("style[data-test]")) style.remove();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Sign-in page", () => {
  it("Scenario: Sign-in page shows the marked book sentence", async () => {
    routedFetch();
    const { container } = renderAppAt("/");
    await signedOut();
    const marks = Array.from(container.querySelectorAll("mark"));
    expect(marks.map((mark) => mark.textContent)).toEqual(["meticulous"]);
    expect(marks[0]?.closest("blockquote")?.textContent).toBe(SENTENCE);
  });

  it("Scenario: Sign-in page is shown at any address", async () => {
    const pages: string[] = [];
    for (const address of [
      "/",
      `/trajectories/${TRAJECTORY_ID}`,
      `/trajectories/${TRAJECTORY_ID}/practice/${SESSION_ID}`,
      "/no/such/page",
    ]) {
      const fetch = routedFetch();
      const view = renderAppAt(address);
      await signedOut();
      expect(screen.getByRole("heading", { level: 1, name: "Kindle Vocab" }), address).toBeInTheDocument();
      expect(screen.getByText(PURPOSE), address).toBeInTheDocument();
      await waitFor(() => {
        expect(screen.getByRole("status"), address).toHaveTextContent(/^ok$/);
      });
      expect(screen.getByRole("status").parentElement, address).toHaveTextContent(/^API: ok$/);
      expect(fetch.mock.calls.filter(([input]) => input === `${API}/health`), address).toHaveLength(1);
      pages.push(view.container.innerHTML);
      view.unmount();
    }
    // The same page each time.
    expect(new Set(pages).size).toBe(1);
  });

  it("Scenario: Sign in starts the managed login redirect", async () => {
    routedFetch();
    const client = makeClient();
    renderPage(client);
    await signedOut();
    expect(client.signinRedirect).not.toHaveBeenCalled();
    await userEvent.click(signIn());
    expect(client.signinRedirect).toHaveBeenCalledTimes(1);
  });

  it("Scenario: Unavailable sign-in disables the button", async () => {
    // Control: with a config that can be read, there is no message and the button works.
    routedFetch();
    const control = renderAppAt("/");
    await signedOut();
    expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument();
    control.unmount();

    const unreadable: (() => Promise<Response>)[] = [
      () => json({}, 404),
      () => json({ issuerUrl: 1 }, 200),
      () => Promise.reject(new TypeError("Failed to fetch")),
    ];
    for (const config of unreadable) {
      routedFetch(config);
      const view = renderAppAt("/");
      expect(await screen.findByRole("alert")).toHaveTextContent(UNAVAILABLE);
      expect(signIn()).toBeDisabled();
      view.unmount();
    }
  });

  // The test DOM has no layout: this checks the page's computed styles, with its real stylesheets.
  it("Scenario: Sign-in page fits a phone", async () => {
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 844);
    applyStyles();
    for (const available of [true, false]) {
      routedFetch(available ? undefined : () => json({}, 404));
      const view = renderPage();
      if (available) await signedOut();
      else expect(await screen.findByText(UNAVAILABLE)).toBeInTheDocument();

      // The page has its own styles: centred on the screen's height, with room at both sides.
      const page = getComputedStyle(screen.getByRole("main"));
      expect(page.display).toBe("grid");
      expect(parseFloat(page.paddingLeft)).toBeGreaterThan(0);
      expect(parseFloat(page.paddingRight)).toBeGreaterThan(0);

      for (const el of view.container.querySelectorAll<HTMLElement>("*")) {
        const style = getComputedStyle(el);
        for (const width of [style.width, style.minWidth]) {
          if (width.endsWith("px")) expect(parseFloat(width), el.tagName).toBeLessThanOrEqual(390);
        }
        expect(style.whiteSpace, el.tagName).not.toMatch(/nowrap|^pre$/);
      }
      expect(parseFloat(getComputedStyle(signIn()).minHeight)).toBeGreaterThanOrEqual(44);
      view.unmount();
    }
  });
});
