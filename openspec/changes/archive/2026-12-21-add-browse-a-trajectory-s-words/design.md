# Design

## Overview

Three read-only routes, served by one new Lambda, answer the trajectory page. Each route finds the caller's own trajectory by `sub`, as uploads do, and then runs hand-written SQL that filters, groups, sorts, counts and pages in Postgres. No route returns more than 25 words, one trajectory's book list, or one word's lookups, so every result stays far below the Data API's 1 MB limit (ADR 0007). One new migration adds two indexes on `app.trajectory_lookups` and a generated `sort_word` column on `app.trajectory_words`, which "A to Z" sorts by. The web app gets a route `/trajectories/:id`. That page keeps book, sort and page in the query string and reuses `Upload` with a new optional callback, so it can refresh after an upload that added something.

## Components

### `app/contracts` (`src/browse.ts`, exported from `src/index.ts`)
Holds the shapes listed under Contracts. Times are epoch milliseconds, as stored, so the browser can format them in its own time zone. Text the Kindle may store as NULL is `null`.

These files are written by this design and are complete for every task. The build (implementer and test author) uses them as they are and does not edit anything under `app/contracts/`: that path is outside the build roles' write paths. The page's upload refresh (tasks 1.5 and 1.9) needs only the existing `UploadResponse`, so it needs no new contract either. If the build finds a shape missing or wrong, that is a design flaw to send back, not something to patch in the build.

### `app/api`
- **Migration `0007-index-trajectory-words-and-lookups.ts`** (appended to `migrations/index.ts`; earlier files unchanged):
  - `CREATE INDEX trajectory_lookups_word_idx ON app.trajectory_lookups (trajectory_id, word_kindle_id, looked_up_at DESC)`, for one word's lookups and for picking the last lookup per word
  - `CREATE INDEX trajectory_lookups_book_idx ON app.trajectory_lookups (trajectory_id, book_kindle_id)`, for the book filter and the per-book word counts
  - `ALTER TABLE app.trajectory_words ADD COLUMN sort_word text GENERATED ALWAYS AS (<expr>) STORED`, the key for "A to Z" (owner's request in revision 1). `<expr>` is built only from immutable built-ins, so it is the same in PGlite and Aurora:
    1. `coalesce(word, '')`
    2. `replace` for the letters that expand to two: `ß`/`ẞ` → `ss`, `æ`/`Æ` → `ae`, `œ`/`Œ` → `oe`
    3. one `translate` that maps the accented Latin letters of the eight supported languages, upper and lower case, to their base ASCII letter (for example `áàâãäåā` → `a`, `ç` → `c`, `éèêëē` → `e`, `íìîïī` → `i`, `ñ` → `n`, `óòôõöőøō` → `o`, `úùûüűū` → `u`, `ýÿ` → `y`, and their capitals)
    4. `lower(...)`, which after step 3 only has ASCII letters left to fold, so the result does not depend on the database's locale
    5. `regexp_replace(..., '[^a-z0-9]', '', 'g')`, which drops punctuation, spaces, apostrophes, hyphens and anything not mapped in step 3
    6. `NULLIF(..., '')`, so a word with nothing left (or no word) has a NULL key
    Adding the column fills it for rows already stored, and every later insert computes it, so `src/uploads.ts` is unchanged (its inserts name their columns). No index on `sort_word` is needed: the sort runs over one trajectory's grouped words, as the other sorts do.
- **`src/browse.ts`** (queries, all with `:name` parameters, scoped by `trajectory_id`):
  - `getTrajectoryDetail(db, trajectory): Promise<TrajectoryDetailResponse>`. Runs one statement for the counts: `count(DISTINCT book_kindle_id)`, `count(DISTINCT word_kindle_id)` and `count(*)` over the lookups. It runs one more for the books, from `trajectory_books` left-joined to `count(DISTINCT word_kindle_id)` per `book_kindle_id`, ordered by `title, kindle_id`. Totals count stored rows. An upload stores no book or word without a lookup, so the lookup-based counts equal the table counts.
  - `countWords(db, trajectoryId, bookId | null): Promise<number>` runs `count(DISTINCT word_kindle_id)` over the lookups, filtered by `(:book::text IS NULL OR book_kindle_id = :book)`.
  - `listWords(db, trajectoryId, query: WordsQuery): Promise<WordEntry[]>`:
    - A CTE `l` holds the filtered lookups.
    - `agg` groups them per word: `count(*)`, `max(looked_up_at)` and `count(DISTINCT book_kindle_id) - 1` as `other_books`. With a filter, `other_books` is always 0, because only one book remains.
    - `last` picks one lookup per word with `DISTINCT ON (word_kindle_id) … ORDER BY word_kindle_id, looked_up_at DESC NULLS LAST, kindle_id DESC`.
    - The query joins `trajectory_words` and `trajectory_books` for the word, the stem and the title.
    - It ends with `ORDER BY <fixed clause> LIMIT 25 OFFSET (:page - 1) * 25`.
    - The ORDER BY clause comes from a constant map keyed by `WordSort`, never from input. Every text comparison uses `COLLATE "C"` (byte order), so the order is identical in PGlite and Aurora:
      - `last`: `last_at DESC NULLS LAST, kindle_id COLLATE "C"`
      - `lookups`: `lookups DESC, last_at DESC NULLS LAST, kindle_id COLLATE "C"`
      - `az`: `sort_word COLLATE "C" NULLS LAST, word COLLATE "C", kindle_id COLLATE "C"`. The `word` step orders words with the same key (such as "Rocky" and "rocky", or "résumé" and "resume") the same way every time, before the Kindle-id tie-break.
  - `listWordLookups(db, trajectoryId, wordId, bookId | null): Promise<WordLookup[] | undefined>` returns `undefined` when `trajectory_words` has no such `(trajectory_id, kindle_id)`. Otherwise it returns that word's lookups, joined to their books' titles, filtered by book when one is given, ordered `looked_up_at DESC NULLS LAST, kindle_id DESC`. A known word with no lookups in the chosen book gives 200 with an empty list.
  - Counts are cast `::int`, and `looked_up_at` is returned as a number (epoch ms is well inside the safe integer range).
- **`src/handlers/browse.ts`** has `handleBrowse(db, caller: { sub }, request: { routeKey, rawPath, rawQueryString, id? })` and a `handler`. It reuses `findOwnTrajectory` from `src/uploads.ts`. A non-UUID or unknown id, or another user's id, gives 404 `BROWSE_MESSAGES.trajectoryNotFound`. It dispatches on the route key:
  - `GET /trajectories/{id}` returns `TrajectoryDetailResponse`. The handler needs the trajectory's name, languages and creation time, so `findOwnTrajectory` is widened, or a sibling `getOwnTrajectory` returning a full `Trajectory` is added, without changing what the upload handler gets.
  - `GET /trajectories/{id}/words`:
    1. Parse `new URLSearchParams(rawQueryString)` into an object and check it with `WordsQuery`. A failure gives 400 with the first issue's message.
    2. Run `countWords`. If `page > max(1, ceil(total / 25))`, answer 400 `pagePastEnd`.
    3. Run `listWords` and answer `{ words, total, page }`.
    Counting first means a page past the end is caught without guessing, and page 1 is always valid.
  - `GET /trajectories/{id}/words/{wordId}/lookups`: the word id is taken from `rawPath` (the segment before `/lookups`) and decoded once with `decodeURIComponent`. A decode error gives 404. The query is checked with `WordLookupsQuery`. An unknown word gives 404 `wordNotFound`.
  - Every body is validated with its contract before it is sent. Unexpected errors give 500 `"internal error"`, as the other handlers do.

### `infra/src/app/api.ts`
A new `BrowseFunction` (`app/api/src/handlers/browse.ts`, database grant and environment as uploads, default timeout) with one `HttpLambdaIntegration`. It has three routes, all with the default JWT authorizer:
- `GET /trajectories/{id}`, added as its own route next to the existing `PATCH`/`DELETE` route on that path
- `GET /trajectories/{id}/words`
- `GET /trajectories/{id}/words/{wordId}/lookups`

No new resource type.

### `app/web`
- **`api.ts`** gets new calls through the existing `call`, so a 400 or 404 message reaches the page as it was sent:
  - `getTrajectory(token, id)`
  - `listWords(token, id, { book?, sort, page })`, which builds the query with `URLSearchParams`
  - `listWordLookups(token, id, wordId, book?)`, which puts `encodeURIComponent(wordId)` in the path
- **`App.tsx`** adds `<Route path="/trajectories/:id" element={<TrajectoryPage />} />`, shown only when signed in, as the home page is.
- **`Trajectories.tsx`**: each name becomes `<Link to={`/trajectories/${id}`}>`. The list's upload is unchanged.
- **`Upload.tsx`** gets an optional prop `onUploaded?: (result: UploadResponse) => void`, called after a successful answer. Nothing else changes, so the list behaves as before and the messages are shared.
- **`TrajectoryPage.tsx`** (new):
  - **Header:** the "<<<" link to `/`, the name, `LANGUAGE_NAMES` of both languages, and the totals line "`b` books, `w` words, `l` lookups".
  - **Not found:** a 404 from `GET /trajectories/{id}` shows "Trajectory not found" and nothing else, including no upload.
  - **Upload:** `<Upload trajectoryId onUploaded>` is rendered at a stable place, so its result message survives the refresh. When `wordsAdded + lookupsAdded > 0`, the page:
    - refetches the detail
    - sets the address to the same book and sort without `page`
    - bumps a `refresh` counter in state, so the words are refetched even if the page was already 1
    An upload that added nothing, or was refused or failed, does not call the refresh, so nothing changes.
  - **Empty:** with `wordCount === 0`, the page shows "No words yet. Upload a Kindle vocab.db first." and no filter, sort or table.
  - **Address state:** `useSearchParams` holds `book`, `sort` and `page`. Defaults are left out (`sort=last`, `page=1`), so they are not written to the address. Changing the book or the sort writes the new value and drops `page`. "Previous" and "Next" write `page`. Each change is a push, so Back restores the state and a reload reads it again. `URLSearchParams` encodes the ids. The address values are passed to the API unchecked: an unknown sort or a page past the end comes back as 400, and the page shows that message as it was sent instead of the table.
  - **Filter:** a `<select>` with "All books (`wordCount` words)" and one option per book, "`title` (`n` words)".
  - **Sort:** a `<select>` with the options "Last looked up", "Most lookups" and "A to Z".
  - **Table:** one row per `WordEntry`:
    - the word, plus " (stem)" when `stem` is not null and `stem.toLowerCase() !== word.toLowerCase()`
    - the lookup count
    - `formatDate(lastLookedUpAt)`
    - the title, plus " +`n` more" when `otherBookCount > 0`
    The pager shows "Previous", "Page `p` of `max(1, ceil(total/25))`" and "Next". "Previous" is disabled on page 1 and "Next" on the last page.
  - **Sentences:** each word is a button. Opening it fetches `listWordLookups` with the current book and shows each lookup in a row under the word: the sentence or "No sentence stored", the book title, and `formatDateTime(lookedUpAt)`. Open rows are local state and close when the table data changes.
  - **Time formatting:** `formatDate(ms)` gives `YYYY-MM-DD` and `formatDateTime(ms)` gives `YYYY-MM-DD HH:MM:SS`. Both read the local `Date` getters, so they use the browser's time zone. Tests set `TZ=Europe/Budapest` for the time zone scenarios.
  - **Phone layout:** inline styles as in `Upload.tsx`: `maxWidth: 100%`, `boxSizing: border-box` and `overflowWrap: anywhere` on titles and sentences, a table with `width: 100%` and wrapping cells, and controls at least 44 px tall.

### Tests
- **Contracts:** fixture responses validate against their schemas.
- **API:** PGlite with the real migrations and the committed fixtures, through `handleUpload` and then `handleBrowse`. Test-created SQLite files cover the 2,500-word case, the two-book word and `de:Bär`. A migration test checks that `sort_word` is filled for rows stored before the migration and computed on insert (for example `Éclair` → `eclair`, `'tis` → `tis`, `Straße` → `strasse`), and that earlier migration files are unchanged.
- **Infra:** the synth test checks the three routes and their authorizer.
- **Web:** component tests with a mocked `fetch`, as the existing ones do, and the 390 × 844 layout check, as for the list. No production file outside the components named above changes for the tests. In particular `src/config.ts` keeps its single `fetchFn("/config.json", …)` call with no fallback: a test whose `fetch` cannot take a relative URL stubs `fetch` (or passes a `fetchFn` to `loadConfig`) so it answers `/config.json`, instead of the app gaining a workaround.

## Contracts

- `app/contracts/src/browse.ts` (new):
  - `WORDS_PAGE_SIZE`, `WORD_SORTS`, `WordSort`, `DEFAULT_WORD_SORT`, `BROWSE_MESSAGES`
  - `WordsQuery` and `WordLookupsQuery` (query-string validation)
  - `TrajectoryBookSummary` and `TrajectoryDetailResponse`
  - `WordEntry` and `WordPageResponse`
  - `WordLookup` and `WordLookupsResponse`
- `app/contracts/src/index.ts`: exports the above. Existing exports are unchanged, and nothing breaks. `UploadResponse` and the upload API are unchanged.

Both files are part of this design's commit, not the build's. The build only imports them.

## Decisions that need an ADR

None. The choices follow existing ADRs: hand-written SQL behind `Db` and an append-only migration list (ADR 0007), and one Lambda per route group, as for uploads. Two local choices are recorded here and do not need an ADR.

- **Validating the address:** the book, sort and page are passed from the address to the API unchecked, and the API is the single validator. Options:
  - (a) validate in the browser and silently fall back to defaults
  - (b) let the API decide and show its 400 message (chosen, because the spec requires the API's message to be shown)
- **A separate Lambda for the browse routes:**
  - (a) extend the trajectories Lambda. It calls Cognito userInfo on every request through `ensureUserId`, which would add latency and an external dependency to read-only page loads.
  - (b) use a separate read-only Lambda that resolves the trajectory by `sub`, like uploads (chosen). An unknown user simply gets 404.
- **"A to Z" key (owner's request in revision 1):** the owner asked for a `sort_word` with special characters removed or replaced, and whether `utf8mb4_0900_ai_ci` can be used. That collation is MySQL's and does not exist in Postgres. Options:
  - (a) an ICU collation such as `und-u-ks-level1` (accent- and case-insensitive, the closest Postgres match to `utf8mb4_0900_ai_ci`). Aurora PostgreSQL has ICU, but PGlite, which the tests run on, is built without it, so tests and deploy would sort differently or the migration would fail in tests.
  - (b) the `unaccent` extension in a generated column. `unaccent()` is not immutable, so it cannot be used in a generated column without a wrapper, and it adds an extension that PGlite may not ship.
  - (c) a `sort_word` filled by the upload code in TypeScript. Rows stored before the migration would need a backfill that SQL cannot reproduce exactly, and the upload code would change.
  - (d) a stored generated column built from `replace`, `translate`, `lower` and `regexp_replace`, sorted with `COLLATE "C"` (chosen). It gives the accent-, case- and punctuation-insensitive order the owner asked for, for the letters of the eight supported languages, is identical in PGlite and Aurora, fills existing rows by itself, and needs no extension, dependency or change to uploads.

## Risks

- **Result size:** every query is bounded: 25 words, one trajectory's books, or one word's lookups. Aggregation happens in SQL, so a 2,500-word trajectory never crosses the 1 MB limit.
- **Speed on large trajectories:** the grouping scans one trajectory's lookups, a few thousand rows per request, served by the new indexes. That is acceptable at this scale and covered by the 2,500-word test.
- **Encoded word ids:** API Gateway's decoding of `pathParameters` is not relied on. The handler decodes the raw path segment exactly once, so `de:Bär`, `%` and `/` inside an id survive. The `de:Bär` test drives `handleBrowse` with an encoded `rawPath`, and the test environment should be checked once after deploy.
- **Collation:** "A to Z" sorts by `sort_word` with `COLLATE "C"`, so PGlite (tests) and Aurora (deploy) give the same order. Letters outside the `translate` map (for example Greek or Cyrillic) are dropped from the key, and a word left with no key sorts last; the full `word` and Kindle-id tie-breaks keep that order total and stable. A word that is only digits after stripping sorts before "a". The fixture test for "abhors", "accrue", "adhesive" proves the first rows hold with the new key.
- **Scope of the migration:** the issue allows "an index" in a new migration; the `sort_word` column goes slightly further, at the owner's request. It is a generated column on an existing table, not a new table, and it changes no stored value.
- **Stale refresh races:** the page ignores answers to requests that an address change or refresh has replaced, using an abort signal or a request counter, so an older answer never overwrites newer data.
- **Contract edits in the build:** an earlier build wrote `app/contracts/src/browse.ts` itself, outside its write paths. The contracts are now written by the design, and the build is told not to touch `app/contracts/`.
- **Totals vs tables:** totals count from lookups. Uploads never store a book or word without a lookup, so the totals match the table counts in the spec's scenarios.

## Open questions

None.
