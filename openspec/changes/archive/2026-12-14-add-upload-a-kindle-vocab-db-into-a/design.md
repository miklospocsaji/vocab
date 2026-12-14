# Design

## Overview

A new Lambda behind `POST /trajectories/{id}/uploads` (JWT authorizer, 30 s timeout) takes the request body as bytes. It checks the size, finds the caller's trajectory, writes the bytes to a private temporary file and parses them with the unchanged `parseVocabDb` (imported by relative path). Then it deletes the file. A pure domain function keeps only the lookups whose book is in the trajectory's foreign language, with the books and words they reference. One transaction inserts books, then words, then lookups. Each batch is one `INSERT … SELECT FROM jsonb_to_recordset(:rows::jsonb) ON CONFLICT DO NOTHING`, wrapped in a CTE that counts the inserted rows. The database decides what is new, so the stored rows are never loaded. Three new migrations create the per-trajectory tables. Their primary key is `(trajectory_id, kindle_id)`, and `ON DELETE CASCADE` from `app.trajectories` handles deletion. The web app gets an upload control in each trajectory row.

## Components

### `app/contracts` (see Contracts)

`UploadResponse`, `UPLOAD_MAX_BYTES`, `UPLOAD_MESSAGES`, and the `SelectVocabForLanguage` / `VocabSelection` types. Error bodies reuse the existing `ApiErrorResponse`.

### `app/domain`

- `src/vocab-import/select.ts`: `selectVocabForLanguage: SelectVocabForLanguage`. It is pure and has no I/O.
  - It normalises each book's language as `lang.split(/[-_]/)[0].toLowerCase()`. A null or empty language never matches.
  - It keeps the lookups whose book matches and counts the others as `lookupsSkipped`.
  - It returns only the books and words those lookups reference, each sorted by id.
- It is exported from `src/index.ts`. `parseVocabDb`, `reimportVocab` and their requirements stay unchanged.
- Why a domain function rather than SQL: the filter is pure logic, and it is easy to test directly. It covers the `en-US`/`EN-gb`, no-language and unused-book/word scenarios without a database.

### `app/api`

**Migrations** (append to `migrations/index.ts`; one statement each, as the runner requires; 0001–0003 untouched):

- `0004-create-trajectory-books`: `app.trajectory_books`
  - columns: `trajectory_id uuid NOT NULL REFERENCES app.trajectories (id) ON DELETE CASCADE`, `kindle_id text NOT NULL`, `title text`, `authors text`, `language text`
  - `PRIMARY KEY (trajectory_id, kindle_id)`
- `0005-create-trajectory-words`: `app.trajectory_words`
  - columns: `trajectory_id` (as above), `kindle_id text NOT NULL`, `word text`, `stem text`, `language text`
  - `PRIMARY KEY (trajectory_id, kindle_id)`
- `0006-create-trajectory-lookups`: `app.trajectory_lookups`
  - columns: `trajectory_id` (as above), `kindle_id text NOT NULL`, `word_kindle_id text NOT NULL`, `book_kindle_id text NOT NULL`, `usage text`, `looked_up_at bigint` (epoch ms exactly as in the file; nullable, as the parser allows)
  - `PRIMARY KEY (trajectory_id, kindle_id)`
  - `FOREIGN KEY (trajectory_id, word_kindle_id) REFERENCES app.trajectory_words (trajectory_id, kindle_id) ON DELETE CASCADE`, and the same for books
- The nullable columns mirror the parser's nullable fields, so values are stored exactly as parsed, `""` stays `""` and `null` stays `null`. The primary keys are the database-level rejection of a duplicate id in one trajectory. The cascade from `app.trajectories` makes the existing `deleteTrajectory` delete the uploaded data, and only that trajectory's data. `trajectories.ts` does not change.

**`src/uploads.ts`** (storage):

- `findOwnTrajectory(db, sub, id): Promise<{ id: string; foreignLanguage: string } | undefined>`
  - SQL: `SELECT t.id, t.foreign_language FROM app.trajectories t JOIN app.users u ON u.id = t.user_id WHERE t.id = :id::uuid AND u.sub = :sub`
  - It matches by `sub` and does not call `ensureUserId`. A caller with no user row cannot own a trajectory, so the answer is 404 and no userInfo call is needed on this slow path.
- `storeUpload(db, trajectoryId, selection): Promise<{ booksAdded; wordsAdded; lookupsAdded }>`
  - It runs inside `db.transaction`: books, then words, then lookups, so the foreign keys hold.
  - It writes in batches of at most 500 rows (constant `BATCH_ROWS`). 3,000 lookups take 6 statements, plus 4 for 2,000 words.
  - Each batch is one statement with two parameters, `:trajectoryId` and `:rows` (a JSON array string). Example for lookups:
    ```sql
    WITH added AS (
      INSERT INTO app.trajectory_lookups (trajectory_id, kindle_id, word_kindle_id, book_kindle_id, usage, looked_up_at)
      SELECT :trajectoryId::uuid, r.id, r.word_id, r.book_id, r.usage, r.ts
      FROM jsonb_to_recordset(:rows::jsonb) AS r(id text, word_id text, book_id text, usage text, ts bigint)
      ON CONFLICT (trajectory_id, kindle_id) DO NOTHING
      RETURNING 1)
    SELECT count(*)::int AS added FROM added
    ```
  - It sums `added` per table. Any error rolls back the transaction, so nothing of the upload stays stored. Existing rows are never updated: `DO NOTHING`, never `DO UPDATE`.
  - `storeUpload` takes the `Db` as a parameter. The atomicity test wraps a PGlite `Db` so that the lookups insert throws after books and words were written.

**`src/handlers/uploads.ts`**: `handleUpload(db, caller: { sub }, request: { id?: string; body: Uint8Array }): Promise<Result>`, plus the Lambda `handler`. Order of checks:

1. `body.byteLength > UPLOAD_MAX_BYTES` → 413 `tooLarge`. This runs before any database call, so an oversized file never wakes the cluster. It also reveals nothing about the trajectory. The spec leaves the order of 404 and 413 open.
2. A missing or non-UUID `id`, or no row from `findOwnTrajectory` → 404 `trajectoryNotFound`.
3. `byteLength === 0` → 400 `notVocabDb`. SQLite would open an empty file as an empty database and report a missing table, which gives the same message, but this check is explicit.
4. The handler writes the bytes to `mkdtemp(join(tmpdir(), "vocab-upload-"))/vocab.db` and calls `parseVocabDb`. In `finally` it runs `rm(dir, { recursive: true, force: true })`, so the file is never kept.
5. It maps parse errors to fixed messages:
   - `VocabImportError` with code `not-sqlite` or `missing-table` → 400 `notVocabDb`
   - code `no-lookups` → 400 `noLookups`
   - any other code, or any other error thrown by the parser (such as SQLite's "malformed") → 400 `damaged`
   - The parser's message, which contains the temporary path, is only logged and never returned.
6. It calls `selectVocabForLanguage(parsed, trajectory.foreignLanguage)`, then `storeUpload`, and answers 200 with `UploadResponse.parse({ ...added, lookupsSkipped })`.
7. Any later error → 500 `"internal error"`, as the other handlers do.

The `handler` decodes `event.body` with `Buffer.from(body, "base64")` when `isBase64Encoded` is set, and from UTF-8 otherwise. A missing body is an empty buffer. It takes `sub` from the JWT claims. Imports from the domain use the relative path `../../../domain/src/index.ts`, as `app/domain` imports the contracts. No dependency is added.

### `infra/src/app/api.ts`

- A new `UploadsFunction` via `nodeFunction`:
  - entry `app/api/src/handlers/uploads.ts`
  - `timeout: Duration.seconds(30)`
  - environment: the database environment only (no `USERINFO_URL`)
  - `props.database.grant(uploads)`
- The route: `api.addRoutes({ path: "/trajectories/{id}/uploads", methods: [POST], integration })`, which gets the default JWT authorizer.
- It is a separate Lambda rather than another route on `TrajectoriesFunction`, so that only the upload gets the 30 s timeout the spec requires. The other routes keep 10 s. `infra/src/lambda.ts` already takes `timeout` and stays unchanged.
- `node:sqlite` is a Node built-in, so esbuild leaves it external.
- CDK assertions in `infra/test/**` check the route, its authorizer and the 30 s timeout.

### `app/web`

- `src/api.ts`: `uploadVocab(token, trajectoryId, file: Blob): Promise<ApiResult<UploadResponse>>`
  - It sends a `POST` with `content-type: application/octet-stream`, the `Blob` as the body and the bearer token.
  - On a non-2xx answer it shows `ApiErrorResponse.message` when that parses.
  - With no response, no usable message, or a 2xx body that fails `UploadResponse`, it shows `UPLOAD_MESSAGES.failed`.
  - It is a separate function because the shared `call` has a different fallback text.
- `src/Upload.tsx`: `<Upload trajectoryId />`, rendered inside each trajectory `Row`.
  - `<label>Kindle vocab.db <input type="file"></label>`, with no `accept` filter, because phone pickers grey out unknown types. It also has an "Upload" button.
  - State: `file`, `uploading`, `message` (one string or the result lines), and `isError`.
  - The button is disabled when there is no file or an upload is running. "Uploading…" is shown while it runs.
  - On press, a file with `file.size > UPLOAD_MAX_BYTES` shows `tooLarge` and sends no request.
  - Choosing a new file clears the previous message, and the button is enabled again, so a new upload needs no reload.
- Result text (pure helper `uploadResultText(r): string[]`):
  - If all four counts are 0: `["Nothing new in this file."]`.
  - Otherwise `Added ${b} books, ${w} words and ${l} lookups.`, plus `Skipped ${s} lookups from books in other languages.` when `s > 0`.
- Layout: the existing `control` style (`maxWidth: 100%`, `border-box`) on the file input and button, and `overflowWrap: anywhere` on the messages. The control is checked by the existing 390 × 844 happy-dom approach.

#### The existing phone-fit test must change (task 1.6)

`app/web/test/Trajectories-edit.test.tsx`, "Scenario: Trajectory screen fits a phone", asserts that **every** `select, input, button` on the trajectory screen is enabled (`toBeEnabled()`) before it dispatches a tap. Once each row renders `<Upload>`, its "Upload" button is disabled until a file is chosen, as the spec "Upload is disabled until a file is chosen" requires. So any correct implementation fails that assertion unchanged. Task 1.6 therefore edits this test as part of its work; the file is under `app/web/test/`, inside the change's allowed paths.

- The edit: after the rows are shown and before the control loop, the test chooses a small file (`new File([new Uint8Array([1])], "vocab.db")`, via `userEvent.upload`) in each row's "Kindle vocab.db" field. Every "Upload" button is then enabled, and the loop keeps asserting that every select, field and button is enabled and tappable. No upload is pressed, so no request is sent. The minimum control count (`>= 7`) still holds and may be raised to include the new controls.
- Nothing else in that test changes: the width checks and the Rename/Delete checks stay as they are.
- Options weighed:
  - **Choose a file in the test first (chosen).** It keeps the test's intent ("every control can be tapped") and also covers the new upload controls, and the trajectory scenario's wording ("every select, field and button can be tapped") is still proved.
  - Exclude disabled buttons from the enabled check: weaker, because a control that is wrongly disabled would no longer be caught.
  - Keep "Upload" enabled and refuse a press without a file, or use `aria-disabled`: contradicts the `vocab-import` requirement that the button is disabled until a file is chosen.
- The phone-fit scenario of `vocab-import` ("Upload control fits a phone") is proved in `app/web/test/Upload.test.tsx` the same way, rendering a row with a chosen file and a shown result.

## Contracts

- **New `app/contracts/src/uploads.ts`:**
  - `UploadResponse` (zod, strict: `booksAdded`, `wordsAdded`, `lookupsAdded`, `lookupsSkipped`, non-negative integers)
  - `UPLOAD_MAX_BYTES` (4 × 1024 × 1024)
  - `UPLOAD_MESSAGES` (the fixed messages for the API and the web app, including the web-only "The upload failed. Please try again.")
  - the types `VocabSelection` and `SelectVocabForLanguage`, the signature of the domain filter
- **`app/contracts/src/index.ts`:** re-exports these.
- **Existing exports:** unchanged; nothing breaks. Error bodies use the existing `ApiErrorResponse`.

## Decisions that need an ADR

- **Batch writes and the database finding what is new.** Each batch is one `INSERT … SELECT FROM jsonb_to_recordset(:rows::jsonb) ON CONFLICT DO NOTHING` per table, counted through `RETURNING` in a CTE. This sets the pattern for every later bulk write through the Data API. Options weighed:
  - Multi-row `VALUES` with numbered scalar parameters (`:id0, :word0, …`): works on both adapters, but the SQL text grows with each row, and there is one parameter per field.
  - `BatchExecuteStatement` of the Data API: it reports no per-row "inserted or skipped" count usable with `ON CONFLICT`, and the `Db` interface and PGlite have no equivalent.
  - Loading the stored ids and diffing with `reimportVocab`: ruled out by the issue, because the 1 MB result limit fails on large trajectories.
  - JSON was chosen because it keeps the `Db` interface unchanged (scalar parameters only), runs identically on PGlite and the Data API, and keeps statements fixed-size. Batches of 500 rows stay well within Data API request limits; a 4 MB file in total is at most about 8 MB of JSON spread over many statements.
- **Per-trajectory copies with composite keys and cascade delete.** The tables are keyed `(trajectory_id, kindle_id)`, with `ON DELETE CASCADE` from `app.trajectories`, instead of shared book/word tables with a link table. This is simpler, matches "each trajectory has its own copy", and makes deletion a database guarantee.

## Risks

- **Time within 30 s.** A wake of about 15 s, plus begin and commit, plus about 10 insert statements. The Data API adapter itself retries the wake for up to 30 s, so a cold upload may still time out at API Gateway. Batching keeps the statement count low. The owner checks the real time in `test`, which PGlite cannot measure. If it is too slow, `BATCH_ROWS` can grow without a design change.
- **Lambda's 6 MB request limit.** 4 MB becomes about 5.6 MB in base64. A larger body is refused by Lambda or API Gateway before the handler runs, with their own 413 message. The web app refuses such files before sending, so users do not see that message.
- **Path leaks.** The parser's messages contain the temporary path. The handler never forwards them and maps only error codes to `UPLOAD_MESSAGES`. A test asserts that every 400/413 message is one of the fixed strings.
- **Temporary files.** Each upload uses its own `mkdtemp` directory, removed in `finally`, so concurrent invocations in one container do not collide, and `/tmp` (512 MB) does not fill up.
- **Text Postgres cannot store.** A string with a NUL character (`\u0000`) is rejected by `jsonb` and `text`. Such a file fails with 500 and stores nothing, because the transaction rolls back. Kindle does not write NULs, so the design accepts this.
- **Concurrent uploads into one trajectory.** The primary keys plus `ON CONFLICT DO NOTHING` keep both uploads correct. Each counts only its own inserts.
- **A trajectory deleted during an upload.** The foreign key fails, the transaction rolls back, and the caller gets 500. This is rare and leaves no partial data.
- **Existing web tests assume every control is enabled.** The upload button is disabled by design until a file is chosen, so the existing phone-fit test is updated in task 1.6 (see `app/web`). Other existing web tests that count or query buttons by role should use names ("Rename", "Delete", "Upload") rather than positions, so the added controls do not shift them.
- **`node:sqlite` in the bundle.** It must stay external. Synth in CI bundles the handler; the CDK test catches a bundling failure.

## Open questions

None.
