# Design

## Overview

A new migration adds `app.trajectories`. The database enforces every rule as well: different languages, one row per user and language pair, and one name per user ignoring case. A single new Lambda, `app/api/src/handlers/trajectories.ts`, serves the four routes and dispatches on `event.routeKey`. It reaches the database through the existing `Db` interface (the Data API in AWS, PGlite in tests). Its routes sit behind the HTTP API's default JWT authorizer. Every SQL statement is scoped by the caller's `user_id`, so another user's row looks exactly like a missing one (404). Request, response and error shapes are zod contracts in `app/contracts/src/trajectories.ts`, and the API and the web app both use them. On the home page, a signed-in user gets a `Trajectories` component with the list, the create form and the per-row Rename and Delete controls. It uses fetch helpers in `app/web/src/api.ts`.

## Components

### `app/contracts` (written in this session)

- `src/trajectories.ts`, exported from `src/index.ts`:
  - `LANGUAGE_CODES`, `Language` (a zod enum) and `LANGUAGE_NAMES` (code to English name)
  - `TrajectoryName` (trimmed, 1 to 60) and `TRAJECTORY_NAME_MAX`
  - `Trajectory`, `TrajectoryListResponse`, `CreateTrajectoryRequest`, `RenameTrajectoryRequest` and `ApiErrorResponse`
- The schemas carry user-facing error messages. A handler answers a failed parse with 400 and the first issue's `message`.

### `app/api`

- **Two new migrations**, appended in this order to `migrations` in `src/migrations/index.ts`. `0001` stays untouched. A `Migration` holds exactly one statement (`app/api/src/migrate.ts`), and both run in the runner's transaction.
  - `src/migrations/0002-create-trajectories.ts` (`createTrajectories`) creates the table.
  - `src/migrations/0003-index-trajectory-names.ts` (`indexTrajectoryNames`) creates the case-insensitive name index.
  ```sql
  CREATE TABLE app.trajectories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES app.users (id) ON DELETE CASCADE,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60 AND name = btrim(name)),
    foreign_language text NOT NULL CHECK (foreign_language ~ '^[a-z]{2}$'),
    own_language text NOT NULL CHECK (own_language ~ '^[a-z]{2}$'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT trajectories_languages_differ CHECK (foreign_language <> own_language),
    CONSTRAINT trajectories_user_pair_key UNIQUE (user_id, foreign_language, own_language)
  );
  CREATE UNIQUE INDEX trajectories_user_name_key ON app.trajectories (user_id, lower(name));
  ```
  The first statement is `0002`, and the `CREATE UNIQUE INDEX` is `0003`. A unique index on an expression cannot be written as a table constraint, so it needs its own statement.
  - `clock_timestamp()` instead of `now()`: rows inserted in one test transaction still get distinct, ordered times.
  - Listing orders by `created_at, id`.
  - The database checks only the format of a language code, not membership of the list. See Decisions.
- **`src/users.ts`** (new): `ensureUserId(db: Db, caller: { sub: string; accessToken: string }, userInfo: (token: string) => Promise<{ sub: string; email: string }>): Promise<string>`.
  - It first runs `SELECT id FROM app.users WHERE sub = :sub`.
  - With no row, it calls userInfo, checks that the returned `sub` matches, and runs the same upsert as `GET /me` (`INSERT … ON CONFLICT (sub) DO UPDATE SET email = EXCLUDED.email RETURNING id`).
  - A userInfo failure throws a `UserInfoError` (a plain class without parameter properties), which the handler maps to 502, as `/me` does.
  - `app.users.email` is `NOT NULL` and the access token carries no email, which is why userInfo is called. It is called only on a caller's very first request, so later requests cost one `SELECT`. `me.ts` is unchanged.
- **`src/trajectories.ts`** (new, pure data access, all statements filtered by `user_id = :userId`):
  - `listTrajectories(db, userId): Promise<Trajectory[]>`
  - `createTrajectory(db, userId, input: { foreignLanguage; ownLanguage; name }): Promise<Trajectory | Conflict>`
  - `renameTrajectory(db, userId, id, name): Promise<Trajectory | Conflict | NotFound>`. Uses `UPDATE … WHERE id = :id AND user_id = :userId RETURNING …`. Zero rows means NotFound.
  - `deleteTrajectory(db, userId, id): Promise<boolean>`. Uses `DELETE … WHERE id = :id AND user_id = :userId RETURNING id`. `false` means 404.
  - Rows are mapped to the `Trajectory` contract. `createdAt` is selected as `to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`, so the Data API and PGlite return the same ISO string.
  - Uniqueness violations are caught and turned into `Conflict` values with a message: "You already have a trajectory from <foreign> to <own>" or "You already have a trajectory named <name>". The constraint name (`trajectories_user_pair_key` or `trajectories_user_name_key`) is matched in the error's `constraint` field (PGlite) or its message text (the Data API's `BadRequestException` quotes it). The database is the single source of truth for duplicates, so there is no check-then-insert race.
- **`src/handlers/trajectories.ts`** (new):
  - `handleTrajectories(db, caller, userInfo, request: { routeKey: string; id?: string; body?: string })` is the testable core, called from PGlite tests. `handler(event)` builds the Data API `Db` once per container, as `me.ts` does. It reads `sub` from the JWT claims and the bearer token from `authorization`, and calls the core.
  - Route handling:
    - `GET /trajectories` answers 200 with `TrajectoryListResponse`.
    - `POST /trajectories` parses the body with `CreateTrajectoryRequest`. Bad JSON or a failed parse gets 400. With no name, the default is ``${LANGUAGE_NAMES[f]} → ${LANGUAGE_NAMES[o]}``. Success answers 201 with `Trajectory`, and a conflict answers 409.
    - `PATCH /trajectories/{id}`: if the body holds `foreignLanguage` or `ownLanguage`, it answers 400 "The languages of a trajectory cannot change" before parsing anything else. Otherwise it parses with `RenameTrajectoryRequest` (400 on failure). It answers 200 with `Trajectory`, 404 or 409.
    - `DELETE /trajectories/{id}` answers 204 with an empty body, or 404.
  - An `{id}` that is not a UUID answers 404 without a query. Postgres would reject the cast, and "does not exist" is the honest answer.
  - The handler never answers 403.
  - Each error body is an `ApiErrorResponse`, with headers `content-type: application/json` and `cache-control: no-store`.
  - The core calls `ensureUserId` first on every route, so `GET /trajectories` creates the row for a new caller.
  - Unexpected errors are logged and answered with 500 "internal error".

### `infra/src/app/api.ts`

- One more `nodeFunction` named `TrajectoriesFunction`:
  - entry `app/api/src/handlers/trajectories.ts`
  - environment `{ ...props.database.environment, USERINFO_URL: props.auth.userInfoUrl }`
  - `props.database.grant(...)`
- Routes: `api.addRoutes` for `/trajectories` (GET, POST) and `/trajectories/{id}` (PATCH, DELETE), with one `HttpLambdaIntegration("Trajectories", fn)` shared between them.
- No `authorizer` option is given, so the routes inherit the default JWT authorizer, as `/me` does.
- CORS already allows any method plus `authorization` and `content-type`.
- The function stays outside the VPC and uses the Data API (ADR 0007), bundled by esbuild locally (ADR 0006).
- `app-stack.ts` changes only if the new construct needs no new props; none are expected.
- `infra/test`: a CDK assertion checks that the four route keys exist and each has `AuthorizationType: JWT`.

### `app/web`

- **`src/api.ts`** gains `listTrajectories(token)`, `createTrajectory(token, body)`, `renameTrajectory(token, id, name)` and `deleteTrajectory(token, id)`.
  - Each sends `Authorization: Bearer <token>` and `content-type: application/json` when it sends a body.
  - Each returns `{ ok: true; value } | { ok: false; message: string }`. On a non-2xx status, `message` is the `ApiErrorResponse.message` when the body parses, or a generic "Something went wrong (status N)" when it does not.
  - Success bodies are parsed with the contracts.
- **`src/Trajectories.tsx`** (new) is rendered by `App.tsx` only when `auth.state === "signed-in"`, so signed-out visitors neither see it nor trigger `GET /trajectories`. It gets the token from `auth.getAccessToken()`.
  - It renders `<h2>Trajectories</h2>`, then either `<p>No trajectories yet</p>` or a `<ul>`.
  - Each `<li>` shows the name, then "<foreign English name> → <own English name>", then a "Rename" and a "Delete" button.
  - The create `<form>` has:
    - a labelled `<select>` "Foreign language", defaulting to the first code that differs from the own language: English
    - a labelled `<select>` "Your language", defaulting to `hu`
    - a labelled text `<input>` "Name". It is optional and sent only when it is non-blank after trimming; blank means "use the default"
    - a "Create" submit button
  - On 201, the trajectory is appended to the list state. On refusal, the message is shown in a `role="alert"` paragraph as it came.
  - **Rename** keeps per-row editing state. The name becomes an `<input aria-label="Name">` with "Save" and "Cancel" buttons. "Save" calls PATCH: success replaces the row and closes the field; refusal shows the message and keeps the field open. "Cancel" restores the view without a request.
  - **Delete** calls `window.confirm(\`Delete trajectory ${name}?\`)` and sends DELETE only when it returns `true`. On 204, the row is removed from state.
- **Phone fit**: only native controls, stacked as block elements, with inline `style={{ maxWidth: "100%", boxSizing: "border-box" }}` on the form controls and `overflowWrap: "anywhere"` on names. There are no fixed widths and no `user-scalable=no`. This is the minimum needed to avoid sideways overflow. It is not styling.
  - happy-dom does no layout. The scenario's test sets the window to 390 × 844 and checks two things: that no element has an explicit width over 390 px, and that every select, input and button is rendered, enabled, and receives a dispatched touch/pointer tap.

## Contracts

- `app/contracts/src/trajectories.ts` (new): `LANGUAGE_CODES`, `Language`, `LANGUAGE_NAMES`, `TRAJECTORY_NAME_MAX`, `TrajectoryName`, `Trajectory`, `TrajectoryListResponse`, `CreateTrajectoryRequest`, `RenameTrajectoryRequest` and `ApiErrorResponse`.
- `app/contracts/src/index.ts`: re-exports the above.
- Existing exports are unchanged, so nothing breaks.
- `GET /trajectories` returns `{ "trajectories": [...] }` rather than a bare array, so fields can be added later without breaking clients.

## Decisions that need an ADR

- **One Lambda per resource, dispatching on `routeKey`, versus one Lambda per route.**
  - Chosen: one Lambda per resource. It means one bundle to build at synth, one cold start shared by the four routes, and one set of grants.
  - Per-route Lambdas give finer IAM and logs, but every route here needs the same grants.
  - This sets the pattern for every later resource (words, practice), so it should be recorded.
- **Per-user isolation by scoping every statement with `user_id`, answering 404 for foreign rows, versus row-level security in Postgres.**
  - The Data API connects as one environment role, so RLS would need `SET` of a session variable per transaction. That adds a round trip, and PGlite would have to be configured the same way.
  - Explicit scoping in the one data-access module (`src/trajectories.ts`) is simpler to test. Every function takes `userId` as a required argument.
  - This is the first per-user data and sets the rule for all later tables.
- **Creating the user row outside `GET /me`, via `ensureUserId`, which calls userInfo only when the row is missing.**
  - Alternatives:
    - a migration that makes `app.users.email` nullable and inserts the row from the `sub` alone. This changes the `auth` capability's data and leaves email empty until `/me` runs.
    - calling userInfo on every request. This adds latency and a Cognito dependency to every call.
  - Every later per-user route reuses `ensureUserId`.

The language check in the database (format `^[a-z]{2}$` only, not the eight codes) is a smaller choice, recorded here rather than in an ADR. The list lives in `app/contracts`, and adding a language should not need a migration that rewrites a CHECK constraint. The API refuses unknown codes before they reach the database.

## Risks

- **Leaking another user's trajectory.**
  - Every query in `src/trajectories.ts` requires `userId`. `UPDATE`/`DELETE` filter by `id AND user_id`, so a foreign id affects zero rows and answers 404, the same as a missing one.
  - PGlite tests with two users cover rename and delete of a foreign row, and check that the row is unchanged.
- **Duplicate detection depends on error text from the Data API.**
  - Matching on the constraint name is stable, because the migration names both constraints.
  - A unit test drives the Data API adapter's error shape with a stubbed client, and PGlite tests cover the real violations. An unrecognised violation falls through to 500, never to a wrong 2xx.
- **Trim mismatch between zod (`String.prototype.trim`, all Unicode whitespace) and `btrim` (spaces only).**
  - The API always trims more than the database checks, so the database never rejects a name the API accepted.
  - zod counts UTF-16 units and `char_length` counts code points. The API is the stricter of the two, so the same holds for length.
- **First-request userInfo call.** If Cognito's userInfo fails, a brand-new caller's first trajectory request gets 502. This is the same failure mode as `GET /me`, and the web app already calls `/me` first, so in practice the row exists.
- **Phone-fit test without layout.** happy-dom cannot measure overflow, so the test checks for the absence of fixed widths and that the controls can be tapped. Real measurement waits for e2e tests (out of scope).
- **`test` database rebuilt on deploy.** Trajectories there vanish, as the proposal accepts. The migration runs on an empty database each time.

## Open questions

None.
