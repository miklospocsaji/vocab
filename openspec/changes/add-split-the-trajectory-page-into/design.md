# Design

## Overview

`TrajectoryPage.tsx` is split into three routed pages under one shared layout. The app's frame loads the trajectory's details once per trajectory, so the header can decide about the tabs and all three pages share the heading and totals. Each page loads only its own data when it is opened: Practice the sets, Words the words and the run, Upload nothing. This gives fresh data on every page change without passing refresh keys between pages.

Everything is in `app/web`. It uses the API calls of `api.ts` as they are, and the markup and styles of the prototype (`docs/design/app.js`: `trajHead`, `V.practice`, `setItem`, `V.words`, `V.upload`, `lost`, `V.loading`, and `nav` in `style.css`).

```
App
├─ Frame                      Header (with the tabs), scroll to top, useTrajectory
│  ├─ /                       Trajectories
│  └─ /trajectories/:id       TrajectoryLayout: <main>, heading, loading, not found, error
│     ├─ index                PracticeSetsPage
│     ├─ words                WordsPage
│     └─ upload               UploadPage
└─ /trajectories/:id/practice/:sessionId   PracticePage (unchanged, no frame)
```

## Components

All files are in `app/web/src`.

### `App.tsx`

Holds the routes above. The layout element of today becomes `<Frame health={health} />`. An address in the old form matches the index route; nothing there reads the query, so `book`, `sort` and `page` are ignored.

### `Frame.tsx` (new)

`Frame({ health }): ReactNode` renders `<Header health tabsFor />` and `<Outlet context={trajectory} />`.

- The id is that of `useMatch("/trajectories/:id/*")`, or `undefined` on the list.
- `const trajectory = useTrajectory(id)`.
- `tabsFor` is the id, or `undefined` when there is none or `trajectory.notFound` is true. The tabs are shown while the details load, so the frame does not jump; for an unknown trajectory they disappear with the answer.
- When the pathname changes by anything but the browser's Back or Forward (`useNavigationType() !== "POP"`), an effect calls `window.scrollTo(0, 0)`. Without it, a bottom tab pressed far down the word table would open the next page at its end. The browser keeps restoring the position for Back. A query change on Words does not scroll.

### `trajectory.ts` (new)

```ts
export type TrajectoryState = {
  detail: TrajectoryDetailResponse | undefined; // the last answer, kept while a reload runs or after it failed
  error: string | undefined;                    // the message of the latest failed request
  notFound: boolean;
  loading: boolean;                             // the latest request has no answer yet
  reload: () => void;
  runStartRef: RefObject<Promise<void> | undefined>; // see WordsPage
};
export function useTrajectory(id: string | undefined): TrajectoryState;

export type TrajectoryPageContext = Omit<TrajectoryState, "detail"> & { detail: TrajectoryDetailResponse };
export function useTrajectoryPage(): TrajectoryPageContext; // typed useOutletContext, for the three pages
export const trajectoryPath: (id: string, page?: "words" | "upload") => string; // encodes the id
```

- `useTrajectory` calls `getTrajectory` in an effect on `[id, refresh]`, with today's cancel flag; `reload` raises `refresh`. An answer is stored with the `refresh` it belongs to, and `loading` is derived by comparing the two. With no id there is no request.
- A changed id clears the stored answer during render (the pattern `selectionBook` uses today), so one trajectory's data never shows on another's page and a trajectory opened from the list is read afresh.
- "Trajectory not found" is recognised as today, by the API's message. Any other failure sets `error` and keeps `detail`: after an accepted upload, a failed reload must not take the result away.

### `Header.tsx`, `Header.css`

`Header({ health, tabsFor }: { health: Health; tabsFor?: string | undefined })`.

- **Tabs from 760px:** `<TrajectoryTabs>` between the app name and "Account" in the `<header>`.
- **Tabs below 760px:** the same component right after the `<header>`, not in it, with the class `tabs-bottom`.
- **Account menu:** it closes when `useLocation().key` changes, by comparing it with the previous key during render. That covers links followed with the keyboard, the tabs and the browser's Back. It is not remounted with a `key`, because that would lose the focus when it is on "Account". The header stays mounted between the list and a trajectory, so the focus stays on the link that was followed.

### `TrajectoryTabs.tsx`, `TrajectoryTabs.css` (new)

- `TrajectoryTabs({ id, bottom }: { id: string; bottom: boolean })`: `<nav aria-label="Trajectory">` with three `NavLink`s to `trajectoryPath(...)`. "Practice" has `end`. `NavLink` sets `aria-current="page"` by path and ignores the query, so "Words" stays marked with a book chosen. The links carry no query: "Words" opens all books in the default order on page 1.
- `useWideScreen(): boolean`: `window.matchMedia("(min-width: 760px)")` through `useSyncExternalStore`, used by `Header`.
- Styles: the prototype's `nav` rules as `.tabs`, with the current link bold and underlined. Links are grid boxes, at least 44px high in the header and 56px at the bottom.
- `.tabs-bottom` is `position: fixed` at the bottom, full width, `z-index: 1` (below the open menu), on `--ground` with a top line, and with `padding-bottom: env(safe-area-inset-bottom, 0px)`. `index.html` already has `viewport-fit=cover`.
- `:root:has(.tabs-bottom)` gets a `scroll-padding-bottom` a little over the bar's height plus the safe area. The run confirmation on Words is scrolled to with `block: "nearest"`, and a focused control is scrolled into view by the browser; without this both could end up under the bar.

### `TrajectoryLayout.tsx`, `TrajectoryLayout.css` (new)

`TrajectoryLayout(): ReactNode` reads the `TrajectoryState` from the outlet context and renders one `<main className="page trajectory">`:

| State | Content |
| --- | --- |
| `notFound` | `<h1>Trajectory not found</h1>`, "It may have been deleted, or the address is wrong.", and "All trajectories" as `.btn main` |
| No `detail`, no `error` | "Loading…" with `role="status"` |
| No `detail`, `error` | The link "All trajectories" and the message as `.msg bad`, `role="alert"` |
| `detail` | The heading, the message if there is an `error`, and `<Outlet context>` for the page |

- **Heading** (`.head`): "All trajectories" linking to `/` (`.trajectory-back`: 15px, 44px high, `inline-grid`), the name as `h1`, and one `.quiet` line. The line has the pair "<foreign> → <own>" in a `<span>`, left out when it equals the name, and the totals in another `<span>`, worded as today. The spans let each text be found on its own.
- On Words and Upload the heading has `.trajectory-slim` with the prototype's smaller title. The layout decides that with `useMatch("/trajectories/:id")`, which matches Practice only.
- **Room for the bottom tabs:** `.trajectory` has a `padding-bottom` of the bar's height, the page's own 56px and the safe area. From 760px it is 56px again. Phone styles are the base and `min-width: 760px` changes them, as in `design.css`, so the CSS and `useWideScreen` switch at the same width.
- `.trajectory-lead` is the prototype's large text for "Loading…" and for the empty message on Words.

The layout replaces the pages' own not-found and error handling. A page is mounted only when `detail` is known, and stays mounted during a reload.

### `PracticeSetsPage.tsx` (from `PracticeSection.tsx`)

`PracticeSetsPage(): ReactNode`. The name keeps it apart from `PracticePage`, the page of a running session. It keeps the logic of `PracticeSection`: list, create, start, continue and delete, and the list read again after each change. `refreshKey` goes: the page reads `listPracticeSets` when it is mounted, which is each time it is opened.

Layout: `.two`, with the list in a `.stack` on the left and the form as a `.sheet` on the right.

- **List**, under `<h2>Practice sets</h2>`, the first that applies:
  1. a load error, as `.msg bad` with `role="alert"`
  2. sets: `ul.items`
  3. translated words: "No sets yet. Create one from random translated words."
  4. no stored words, once `loading` is false: "No words yet. Upload a Kindle vocab.db first." and "Upload words" (`.btn main`)
  5. the answer of `listPracticeSets` has 0 translated words: "Translate some words first." and "Go to words" (`.btn main`)

  Until the answer is there, 3 and 5 do not apply and nothing is shown.
- **Set** (`PracticeSetItem`): `.line` with the name (`.name`), "<n> words", the date and ". Unfinished" while it has an unfinished session, as in the prototype; number and date stay in their own `<span>`s. "Continue" is `.btn main`, "Practise" `.btn`, "Delete" `.link`. The confirmation is `.ask` below the line, with "Yes, delete" (`.btn dont`) and "Cancel"; "Cancel" focuses "Delete" again, as a trajectory's row does.
- **Sheet**, `<h2>New set</h2>`: "Random words from your <n> translated words." (or "word" for 1), or "Translate some words first." with 0; the field "Number of words" (`inputMode="numeric"`); `.btn small` "10", "20" and "30" of `type="button"`; the field "Name" with the placeholder "20 random words"; "Create set" (`.btn main`); the API's message as `.msg bad`.
- A shortcut only sets the state of "Number of words". It is disabled when the number of translated words is unknown or lower than its number. The fields and "Create set" are disabled as today.

With nothing translated, "Translate some words first." stands beside the button and in the sheet, as in the approved prototype: on a phone the disabled form is a screen away from the first one.

### `WordsPage.tsx` (from `TrajectoryPage.tsx`)

`WordsPage(): ReactNode` keeps today's markup, inline styles and logic of the filters, the run, the table and the paging, inside a `<div className="stack">`, for a later issue to restyle. What changes:

- The detail request, the heading, `Upload`, `PracticeSection`, `onUploaded` and `firstTranslations` go. `detail` comes from `useTrajectoryPage()`. `refresh` stays, only to read the words again after a run.
- Without stored words, and once `loading` is false, it shows only the empty message (`.trajectory-lead`) and "Upload words" (`.btn main`). While `loading` it shows nothing in that place, so "See the words" after a first upload does not flash "No words yet".
- **Run across pages:** a run lives in the worker, so leaving Words only stops the polling, as the effect's cleanup does today. When Words is opened, it reads the latest run at once and polls an unfinished one every `TRANSLATION_RUN_POLL_MS`; the words are read then too. So progress, result, counts and markers are right after coming back.
- **Start still running when the user leaves:** starting a large run can take seconds. `start` puts its promise, which never rejects, in `runStartRef`, and the effect that reads the latest run awaits it first. Otherwise a quick return could read "no run" before the API has stored it, and show no progress until a reload.

### `UploadPage.tsx`, `UploadPage.css` (from `Upload.tsx`)

`UploadPage(): ReactNode`, and `uploadResultText(r)` as today. The sending, the size check and the messages stay as they are, as one state: idle, uploading, failed with a message, or done with the `UploadResponse`.

- Layout: `.two`. Left: `<h2>Upload from your Kindle</h2>` and an `<ol className="stack upload-steps">` with the three texts of the spec. The numbers are the list's own (`list-style: decimal`), not part of the text.
- Right: a `.sheet` with the field "Kindle vocab.db" (the prototype's padding, set as `.field .upload-file`), "Upload" (`.btn main`), then "Uploading…" (`role="status"`), the error (`.msg bad`, `role="alert"`), or the result (`.msg`, `role="status"`) with "See the words", a `.btn` link to `trajectoryPath(id, "words")`.
- Every accepted upload calls `reload()`, also one that added nothing: one more small request instead of a condition. A refused or failed one does not. The page stays mounted, so the result stays.
- Choosing another file or sending again takes the result and "See the words" away.

### `Trajectories.tsx`

- "Upload" links to `trajectoryPath(t.id, "upload")`, the name to `trajectoryPath(t.id)`.
- "Rename" gets a ref. "Save", once accepted, and "Cancel" set a `focusRename` ref; an effect on `mode` focuses "Rename" when the row is idle again and clears the ref. It cannot be focused in the handler, because the button is not rendered while the form is open. After a refused name the mode does not change, so the focus stays in the form.

### Removed and unchanged

`TrajectoryPage.tsx`, `PracticeSection.tsx` and `Upload.tsx` are gone at the end. `PracticePage.tsx` needs no change: "Back to the trajectory" already links to `/trajectories/<id>`. Its `<main>` has no class yet, so the last block of `design.css` stays.

### Tests

- The test DOM (happy-dom) has no layout, and Vitest leaves imported CSS empty. Tests of styles put the stylesheets into the document, as `Header.test.tsx` and `ControlHeights.test.tsx` do, and must add the new CSS files to their lists.
- `useWideScreen` calls `window.matchMedia` at render time, so a test chooses the width by stubbing `matchMedia`. Stubbing `innerWidth` alone may not reach it.
- Real overlap, wrapping and scrolling can only be seen in a browser.

## Contracts

No contract changes. The change is in the web app only and uses the existing responses.

### Interim forms

None.

## Decisions that need an ADR

None. ADR 0009 already decides the split into three pages and the look. The choices below are local to `app/web`:

- **Who loads the trajectory's details.** Options: each page, the trajectory's layout route, or the frame. Each page would repeat the request and make the heading flicker between tabs. The layout route is below the header, which must know about "not found" to leave out the tabs, so it would have to report upwards through an effect. The frame was taken: data only flows down.
- **How the tabs move at 760px.** Options: two `<nav>`s with one hidden by CSS, one `<nav>` in the header moved by `position: fixed`, or one `<nav>` placed by `matchMedia`. Two put every link in the document twice. One in the header would still be part of the header on a phone, for a screen reader too, against the spec. `matchMedia` was taken: exactly one set of links, in the right place, at the cost of the breakpoint standing in one TypeScript file as well as in the CSS.
- **Where a run's state lives.** Options: in the frame, polling on all pages, or in Words, read again when it is opened. The owner accepted that Practice does not follow a run, so polling elsewhere would only cost requests. Words was taken.
- **Tabs as routes or as state in one page.** The spec gives each page an address, so they are routes.

## Risks

- **A run request sooner than 3 seconds after the last one.** Opening Words reads the run at once, also when the user left it a moment ago, exactly as a reload does today. The limit is kept for the refreshing while the progress is shown. Delaying the first read would show no progress for up to 3 seconds.
- **Uploading, then leaving.** An upload that ends after the user left calls `reload()` of the frame. This reads the totals of whatever trajectory is then open, or nothing on the list, so it does no harm. Nothing else is built for this case, as the proposal says.
- **Details stay loaded between tabs.** Words uploaded in another browser tab show in the totals only after a reload of the page or when the trajectory is opened again. The word table and the sets are always read afresh.
- **Bottom tabs covering content.** The layout's bottom padding and the root's scroll padding both hold the bar's height. Both are needed: the first for the end of the page, the second for what is scrolled into view.
- **Moving about 600 lines of Words.** A behaviour could get lost. The logic moves unchanged, and the existing tests of the table, filters, runs and translations move to the new address with their assertions as they are.
- **Style order.** The pages' CSS must come after `design.css` to win over `.page` and `.field input`; `main.tsx` already imports `design.css` before `App`.

## Open questions

None.
