# Design

## Overview

`App` decides once who is looking. Anyone who is not signed in gets the new `SignInPage`, at every address. A signed-in user gets the routes, where a layout route puts the new `Header` above the list and the trajectory's page; the practice session stays outside that layout route and so has no header. `App` also makes the one `GET /health` call and hands its answer to whichever of the two shows it. The trajectory list is rebuilt with the classes of `design.css`, following the prototype's `V.home`. The trajectory page only gets two minimum heights.

Only `app/web` and three documents change. There is no new dependency.

## Components

All paths are under `app/web/src/` unless given in full.

### `main.tsx`

The font and `design.css` imports move above the import of `App.tsx`. Vite writes CSS in import order, and `App` now brings in page styles: with today's order they would come before `design.css` and lose to it at equal specificity.

### `App.tsx`

- `App()`: calls `useAuth()` and `useHealth()`. When `auth.state` is not `"signed-in"` it returns `<SignInPage health={health} />` without looking at the address. Otherwise it returns the routes:

  | Route | Element |
  | --- | --- |
  | layout route without a path | `<Header health={health} />` and `<Outlet />` |
  | `/`, in the layout route | `<Trajectories />` |
  | `/trajectories/:id`, in the layout route | `<TrajectoryPage />` |
  | `/trajectories/:id/practice/:sessionId`, outside it | `<PracticePage />` |

- `Health` and `TrajectoryRoute` go.
- A signed-in user at an unknown address still sees a blank page, which the proposal leaves out of scope.

### `Health.tsx` (new)

- `type Health = { database: HealthState; commit?: string }`, with `HealthState` from `api.ts`.
- `useHealth(): Health`: starts as `{ database: "checking" }` and calls the existing `fetchHealth` once, in an effect with an `AbortController`, as today's `Health` component does.
- `HealthLine({ health }): ReactNode`: `<p className="quiet">API: <span role="status">{health.database}</span></p>`, today's markup, used by both the sign-in page and the menu.

### `SignInPage.tsx` and `SignInPage.css` (new)

- `SignInPage({ health })`: `<main className="sign-in">` with, in order: an `h1` "Kindle Vocab"; a `blockquote` with `<mark>` around "meticulous" only; "Practise the words you looked up on your Kindle."; when unavailable, `<p className="msg bad" role="alert">` with "Sign-in is not available right now."; a real `<button className="btn main">` "Sign in", disabled while `auth.state` is `"unavailable"` or `"loading"`; and `HealthLine`. It never shows the version.
- `SignInPage.css`: the prototype's `.welcome` rules as `.sign-in`, `.sign-in h1` (24px) and `.sign-in blockquote`, with `100dvh` for the height and `vw` instead of `cqw`.

### `Header.tsx` and `Header.css` (new)

- `Header({ health })`: `<header className="header">` with `<Link className="header-brand" to="/">Kindle Vocab</Link>` and `AccountMenu`. The brand is no heading: each page keeps its own `h1`.
- `AccountMenu({ health })`, not exported:
  - State `open`, `false` at first. A wrapper `div.header-account` with a ref holds `<button type="button" className="btn small" aria-expanded={open}>Account</button>` and, only while open, `div.header-menu`.
  - The menu holds the email address (when known), "Version: " with `commit.slice(0, 7)` (when there is a `commit`), `HealthLine`, and "Sign out" as `.btn.small`, which calls `auth.signOut()`.
  - While open, an effect listens on `document`: `pointerdown` outside the wrapper closes the menu, and `keydown` with Escape closes it and gives the focus back to "Account". A press on "Account" itself toggles it.
- `Header.css`: `.header` is a flex row, `max-width: 1080px; margin: auto; padding: 6px 20px; position: relative; z-index: 2`, so it lines up with `.page`. `.header-brand` is an `inline-grid` with `min-height: 44px`, the `--read` font and `margin-right: auto`. `.header-account` is `position: relative`. `.header-menu` is the prototype's `.acct div`: absolute at the right, 270px wide with `max-width: calc(100vw - 40px)`, `--paper`, and `overflow-wrap: anywhere`, which wraps a long email address.

### `Trajectories.tsx` and `Trajectories.css` (new)

`Trajectories()` renders the page's `<main className="page trajectories">`: an `h1` "Trajectories", then `.two` with a `.stack` for the list and the "New trajectory" form after it. `.two` puts the form to the right from 760px and below the list on a phone.

- **List state:** today's single `error` becomes `loadError`, shown above the list, and `createError`, shown in the form, both `.msg.bad` with `role="alert"`. The empty text shows only for a loaded, empty list, so never with a failed request. While loading, neither shows, as today.
- **Empty text:** "No trajectories yet. Create one for each language you read in, then upload your Kindle's words into it.", with the straight apostrophe, as `p.trajectories-empty`.
- **Form:** `form.sheet` with an `h2` "New trajectory", three `label.field` ("Foreign language", "Your language", "Name") and "Create" as `.btn.main`. The name's placeholder is "<foreign> → <own>" for the chosen languages, the name the API gives when the field is empty.
- **`Row`**, one `li` of `ul.items`, with one state `mode: "idle" | "renaming" | "deleting"`, a `draft`, an `error` and `busy` (a deletion is running). Each row has its own state, so one row can be renamed while another asks about its deletion.
  - `idle` and `deleting` show `.line`: the name as `<Link className="name trajectories-name">`, the languages as `p.quiet`, then in a `.row` "Upload" as `<Link className="btn small">`, and "Rename" and "Delete" as `button.link`. Both links go to `/trajectories/<id>`.
  - `renaming` shows a `form.stack` instead of the line: `label.field` "Name" with the focus in the input, "Save" (`.btn.main`) and "Cancel" (`.btn`).
  - `deleting` adds below the line `div.ask` with `role="group"` and `aria-label="Confirm the deletion"`, the question "Delete trajectory <name>? Its words, translations and practice go with it.", "Yes, delete" (`.btn.dont`) and "Cancel" (`.btn`). "Cancel" returns to `idle`, clears the error and gives the focus back to "Delete".
  - "Yes, delete" sets `busy`, which disables the row's buttons, so a second press cannot send a second request and get a 404. On success the row goes. On a failure the message shows as sent, and the row and its confirmation stay, so the user can try again or cancel, as for a practice set.
- `window.confirm`, the inline styles, the use of `Upload`, and `NameLink` with its `useInRouterContext` branch all go. The list then always needs a router, and its tests render it in a `MemoryRouter`.
- `Trajectories.css`: `.trajectories { overflow-wrap: anywhere; }`, which also wraps a 60-character name in the question and in messages; `.trajectories-name` (`display: inline-flex; align-items: center; min-height: 44px`); `.trajectories-empty` (the prototype's 26px `--read` text).

Data: `listTrajectories`, `createTrajectory`, `renameTrajectory` and `deleteTrajectory` of `api.ts`, all unchanged.

### `TrajectoryPage.tsx` and `Upload.tsx`

- The "<<<" link gets `display: inline-flex`, `alignItems: center` and `minHeight: 44`, the inline style `PracticePage.tsx` already has on its link back.
- The file input gets `minHeight: 44` added to its existing inline style, as the button beside it has.
- Every other control on this page, in `PracticeSection.tsx`, in `Translation.tsx` and in `PracticePage.tsx` already has `minHeight: 44`. Nothing else changes there, and `Upload`'s props and behaviour stay.

### Documents

`navigation` is added to the list of capabilities in `openspec/config.yaml`, `docs/brief.md` (section 3) and `docs/adr/0004-openspec-usage.md`. `docs/design-system.md` and `design.css` do not change.

### Tests in `app/web/test/`

A task that changes a component updates these with it, since they fail otherwise:

| File | Why |
| --- | --- |
| `App.test.tsx`, `Version.test.tsx` | The email address, version, health and "Sign out" are only there once "Account" is pressed |
| `TrajectoryRunProgress.test.tsx` ("Run controls fit a phone"), `TrajectorySentences.test.tsx` ("Trajectory page fits a phone") | They ask every button of the document for an inline `minHeight`; the header's button has a class instead. They look inside `main` from now on |
| `Trajectories.test.tsx`, `Trajectories-edit.test.tsx` | A router, the new empty text, and the confirmation in the page instead of a stubbed `confirm` |
| `Upload.test.tsx` | It uploads from the list; it renders `<Upload>` or the trajectory's page instead |
| `TrajectoryPage.test.tsx` | "Trajectory page has the upload controls" expects a file field in the list |

The test DOM has no layout and Vitest leaves imported CSS empty. Unit tests can therefore check the markup, the classes, and the rules of a stylesheet read as a file (`node:fs`); real widths, heights and "beside" or "below" need a browser at 390 × 844 and 1280 × 800.

## Contracts

No contract changes.

### Interim forms

None.

## Decisions that need an ADR

None. The look is ADR 0009, and the new capability `navigation` is the owner's decision, recorded in the list of ADR 0004. The choices below are local to the web app:

- **Who makes the health call: `App`, once.** Calling it in the header and in the sign-in page was the alternative. But the sign-in page also shows while the session is checked, so every signed-in load would send two requests, and the spec allows exactly one. Calling it when the menu opens would repeat it or need a cache.
- **Header by a layout route.** Rendering `<Header>` inside each page was the alternative. The layout route keeps the header in one place, keeps it mounted between the pages, and leaves out the practice session by where its route stands, in all its states, including "Practice session not found".
- **Sign-in check before the routes.** Wrapping each route, as `TrajectoryRoute` does, misses addresses without a route, and the sign-in page must show at any address.
- **The menu is a button with `aria-expanded`, not the prototype's `<details>`.** `<details>` closes on neither Escape nor a press outside, so its own open state would have to be kept in step with React's. Rendering the menu only while open also keeps its texts, and its `role="status"`, off the page. It is not a `role="menu"`, because it holds text and one button.
- **`pointerdown`, not `click`, for a press outside.** Some phone browsers send no `click` to the document for a press on plain text.
- **44px for "<<<" and the file field stays inline.** No class of `design.css` covers either without changing its look, and new CSS files for two declarations would last only until these pages are restyled. The restyled pages use classes and CSS files only.
- **The name's 44px is in `Trajectories.css`, not in `.items .name`.** The other `.name`, of a practice set, is no link, and `design.css` is frozen by ADR 0009.

## Risks

- **The health in the menu can be old.** It is as old as the last load of the app. The spec asks for one call; a reload asks again.
- **Page styles could lose to `design.css`.** The new import order in `main.tsx` prevents it, but no unit test sees it: check the built page in a browser.
- **Restyling could leak into the unstyled pages.** Class names are global, so new ones start with `sign-in`, `header` or `trajectories`. The trajectory and practice pages keep a `<main>` without a class, which the temporary block of `design.css` styles.
- **The menu could cover or widen the page on a phone.** It is absolute, so it moves nothing, and its `max-width` keeps it inside the screen.
- **A wrong press could delete a trajectory.** Opening the confirmation does not move the focus to "Yes, delete", so Enter pressed twice cannot delete.

## Open questions

None.
