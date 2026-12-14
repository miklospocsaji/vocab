# Proposal

## Why

A learner's words come from their Kindle, in `vocab.db` (brief, "Source data"). The app can already parse that file (`parseVocabDb` in `app/domain`), and a signed-in user can create trajectories, but nothing connects the two: no book, word or lookup is stored anywhere yet. This change adds the upload, so a user puts their `vocab.db` into one of their trajectories and its books, words and lookups are stored there. Enrichment and practice both build on this stored data, so it has to come first.

## What Changes

- New authenticated route `POST /trajectories/{id}/uploads`. The request body is the file's bytes (`application/octet-stream`); the answer is 200 with the number of books, words and lookups added and the number of lookups skipped because of their book's language. The response is a new contract in `app/contracts`.
- What is stored, per trajectory, exactly as in the file: books (Kindle id, title, authors, language), words (Kindle id, word, stem, language) and lookups (Kindle id, word, book, usage sentence, time). Every lookup is kept, so a word looked up three times keeps three contexts. Other columns and tables of the file are not stored.
- A lookup is stored only when its **book's** language is the trajectory's foreign language, with regional codes counting as their language and case ignored (`en-US` and `en-GB` are English). Other lookups, including those from books with no language, are skipped and counted; this is not an error. Books and words with no stored lookup are not stored.
- Each trajectory holds its own copy. A repeated upload adds only rows the trajectory does not have yet, compared by Kindle id, and never changes or removes stored rows, even when the file is older. An upload is stored completely or not at all.
- The database finds what is new: rows already stored are skipped by the database and the inserted rows are counted, rather than loading the trajectory's stored lookups (the Data API returns about 1 MB per query at most, ADR 0007). Rows are written in batches so a file of 2,000 words and 3,000 lookups fits within API Gateway's 30 seconds. The upload Lambda's timeout is 30 seconds (owner decision), up from the 10-second default, because a paused database takes about 15 seconds to wake (ADR 0007) and API Gateway answers within 30 seconds at most. The owner will check the real upload time in the `test` environment; the tests here run on PGlite and cannot measure it.
- New tables from new migrations; earlier migrations stay unchanged. The database itself refuses the same book, word or lookup twice in one trajectory.
- Refused files get fixed messages that never contain a server path: 400 "This file is not a Kindle vocab.db" (empty, not SQLite, or missing table), 400 "This vocab.db has no lookups", 400 "This vocab.db is damaged and cannot be read" (any other import error), 413 "The file is larger than 4 MB" (over 4 × 1024 × 1024 bytes), and 404 "Trajectory not found" for another user's or a missing trajectory. When a request qualifies for both 404 and 413 (a file over 4 MB into another user's or a missing trajectory), either answer is acceptable; the owner leaves the order to the design, and the spec does not fix it.
- The file goes through the API, not S3: 4 MB stays under Lambda's 6 MB request limit once base64-encoded. It is not kept after the import.
- Deleting a trajectory also deletes its books, words and lookups. The delete confirmation is unchanged. This modifies the `trajectories` delete requirement, which until now deleted only the trajectory.
- Web app: each listed trajectory gets a "Kindle vocab.db" file field and an "Upload" button, shows "Uploading…" while it runs, and shows the result or error at that trajectory. Files over 4 MB are refused in the browser and not sent. It works on a 390 × 844 touch screen.
- The parser (`parseVocabDb`) and the existing `vocab-import` requirements stay unchanged. No breaking changes.
- **Out of scope:**
  - enrichment, translations and practice
  - EPUB upload and paragraph context
  - showing the stored books, words or sentences (only the upload result is shown)
  - files over 4 MB, upload progress in percent, drag and drop
  - choosing which books to import, undoing an upload
  - uploading into several trajectories at once, creating a trajectory from a file
  - styling
  - new dependencies

## Capabilities

### New Capabilities

### Modified Capabilities

- `vocab-import`: adds storing an uploaded `vocab.db` in a trajectory, the upload route with its counts and errors, and the web app's upload control. The existing parse and re-import requirements are unchanged; new requirements are ADDED. Language filtering lives here rather than in `trajectories` because it decides which parsed rows are imported.
- `trajectories`: deleting a trajectory now also deletes its stored books, words and lookups. The existing delete requirement is MODIFIED to say so. The upload control sits in the trajectory list, but it is specified under `vocab-import` because its behaviour is the upload's, not the trajectory's. The owner confirmed this split between the two capabilities.

`auth` gets no delta: the new route falls under its existing requirement that every route except `GET /health` uses the JWT authorizer.

## Impact

- `app/contracts`: the upload response contract (added books, words, lookups and skipped lookups) and the error message contract.
- `app/api`: new migrations for the trajectory's books, words and lookups tables, with uniqueness per trajectory and deletion with the trajectory; the upload handler, which imports the parser by its relative path from `app/domain` (`@vocab/domain` is not a dependency of `app/api`). Uses the existing `Db` interface (Data API in AWS, PGlite in tests).
- `app/web`: the file field, "Upload" button and result and error messages for each trajectory.
- `infra/src/app-stack.ts` and `infra/src/app/**`: the new route and Lambda behind the existing JWT authorizer, with a timeout of 30 seconds; `infra/test/**` for its assertions.
- Unchanged: the base stacks, `infra/config.ts`, `infra/bin/`, `infra/scripts/`, `infra/src/lambda.ts`, the package manifests and the lockfile. No dependency is added.
- Tests run without AWS: Vitest with PGlite and the two fixtures, CDK assertions for the route, happy-dom for the web app.
- The `test` database is rebuilt on every deploy of a new commit, so uploads in `test` do not survive a deploy. This is expected.
- **Complexity: large.** The change spans two capabilities, adds new infrastructure (a route and Lambda in the app stack), new tables and a new contract, and handles per-user data behind auth, where another user's trajectory must stay invisible. `openspec/config.yaml` rates several capabilities, new infrastructure or anything touching security as large. The owner accepted this rating.
