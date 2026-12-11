# Proposal

## Why

A learner studies one or more foreign languages, each into their own language (brief, "Users and trajectories"). A learning trajectory is that pair, such as English → Hungarian. Every later feature hangs off it: the `vocab.db` upload files words under the trajectory of the book's language, and practice filters by trajectory. Nothing in the app can own personal data per user yet. Sign-in now creates `app.users` rows, so trajectories can be the first data that belongs to a user. They have to exist before the upload work item can start.

## What Changes

- A trajectory belongs to one user. It holds a name, a foreign language, the user's own language and a creation time, and is stored in a new `app.trajectories` table that references `app.users`. The table comes from a new migration, and the migrations stay append-only.
- Languages are ISO 639-1 codes from a fixed list in `app/contracts` (`en`, `de`, `fr`, `es`, `it`, `pt`, `nl`, `hu`), each shown by its English name. The two languages must differ, and a user has at most one trajectory per language pair.
- The name is required: 1 to 60 characters once trimmed, and unique per user regardless of case. When no name is given, it defaults to "<foreign> → <own>". After creation, only the name can change.
- The database enforces the constraints as well as the API.
- New authenticated API routes: `GET /trajectories`, `POST /trajectories` (201), `PATCH /trajectories/{id}` and `DELETE /trajectories/{id}` (204).
  - Invalid input gets 400 and a duplicate gets 409, each with a message the web app can show. The owner confirmed 409 for a duplicate pair or name.
  - A `PATCH` that includes a foreign or own language gets 400 rather than silently ignoring it, so a client that tries to change the languages learns that it cannot (owner decision).
  - Another user's trajectory, or one that does not exist, gets 404, never 403.
  - The caller's user row is created on first use, as `GET /me` does.
- Web app home page, for signed-in users: a "Trajectories" list, a create form, and "Rename" and "Delete" buttons with confirmation before a delete. These work on a 390 × 844 touch screen.
- No breaking changes. Signed-out visitors see the same screen as today.
- **Out of scope:**
  - uploading `vocab.db` and words in a trajectory (the next work item); for now, deleting a trajectory deletes only the trajectory
  - a mother-language setting of its own (the own language is chosen per trajectory)
  - sharing trajectories between users, ordering them by hand, archiving them
  - styling
  - e2e tests
  - new dependencies

## Capabilities

### New Capabilities

- `trajectories`: a signed-in user creates, lists, renames and deletes their own learning trajectories (foreign language → own language), in the API and the web app. It is listed in `openspec/config.yaml` and the brief, but has no spec yet, so this change creates it.

### Modified Capabilities

None. `auth` already requires a JWT authorizer on every route except `GET /health` and limits signed-out visitors to the sign-in screen. The new routes and screens fall under those requirements without changing them, so `auth` gets no delta.

## Impact

- `app/contracts`: the language list and English names, and the request, response and error contracts for the trajectory routes.
- `app/api`: a new migration for `app.trajectories`, and the handlers for the four routes, using the existing `Db` interface (the Data API in AWS, PGlite in tests). The handlers create the caller's user row on first use, as `GET /me` does.
- `app/web`: the home page list, the form, and the rename and delete controls.
- `infra/src/app-stack.ts` and `infra/src/app/**`: the new routes and Lambdas. They sit behind the existing JWT authorizer, outside the VPC, and reach the database through the Data API (ADR 0007). Synth stays free of credentials and lookups, with no Docker assets (ADR 0006).
- Unchanged: the base stacks, `infra/config.ts`, `infra/bin/`, `infra/scripts/`, the package manifests and the lockfile.
- The `test` database is rebuilt on every deploy of a new commit, so trajectories in `test` do not survive a deploy. This is expected.
- **Complexity: large.** The change adds new infrastructure (routes and Lambdas in the app stack), a schema change and new contracts. It is also security-relevant: it is the first per-user data and must isolate each user's data from every other user. `openspec/config.yaml` rates "new infrastructure, or anything touching auth or security" as large, even though only one capability's spec changes. The owner accepted this rating.
