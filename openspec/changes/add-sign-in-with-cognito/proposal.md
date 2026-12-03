# Proposal

## Why

The app is a public walking skeleton: anyone can call the API. Every next feature (trajectories, the `vocab.db` upload, practice) holds the owner's personal data, so the app must know who is calling before those features exist. This change adds the `auth` capability (brief, section 4): admin-created Cognito users per environment, sign-in in the web app, an API that refuses callers without a valid token, and users as database rows so later data can be owned per user (the data model stays multi-user).

## What Changes

- One Cognito user pool per environment, in the app stack (`VocabApp-test`, `VocabApp-prod`), so a test user can never sign in to prod. No self sign-up: users are created by an administrator, sign in with email and password, and set a new password at first sign-in.
- The prod pool is retained when its stack is deleted and has deletion protection; the test pool may be destroyed with its stack. Rebuilding the test database does not touch the pool.
- A public app client (no secret) using Cognito managed login on the pool's Cognito domain, authorization code flow with PKCE and the `openid` and `email` scopes (needed for the userInfo call below). The domain prefixes are `vocab-test` and `vocab-prod` (owner decision). The only callback and sign-out URL is the environment's own web origin.
- Web app: a signed-out visitor sees only the app's name, the API's health and a "Sign in" button; a signed-in user sees their email and a "Sign out" button. Sign-out ends the Cognito session too. Expired access tokens are renewed silently with the refresh token; on failure the user is signed out.
- API: every route except `GET /health` requires a valid access token from the environment's own pool, checked by the HTTP API's JWT authorizer (issuer and app client); invalid or missing tokens get 401 without reaching a Lambda. `GET /health` stays public and unchanged.
- New route `GET /me`, with a contract in `app/contracts`, returning at least the caller's app user id and email. It creates the caller's `app.users` row (app user id, unique token `sub`, email) on first call, through a new append-only migration. Owner decisions: the app user id is a generated UUID, not the `sub`; the email comes from the pool's userInfo endpoint, which the `GET /me` Lambda calls with the caller's access token (access tokens carry no email claim); and when userInfo answers a different email than the stored one, `GET /me` updates the row; when the userInfo call fails, `GET /me` fails too (a server error, with no row created or changed). The JWT authorizer still validates tokens without any Lambda; only `GET /me` calls Cognito, and only for userInfo. The Lambdas stay outside the VPC (ADR 0007), so they can reach the Cognito domain.
- The web app reads its auth settings (issuer URL, client id, Cognito domain) at run time from `/config.json`, written into the web bucket at deploy time, not from build-time `VITE_` variables, because the pool ids exist only after a deploy and synth makes no AWS calls (ADR 0006). `VITE_API_URL` is unchanged.
- **BREAKING**: API routes other than `GET /health` now reject unauthenticated callers with 401. Today there are no such routes, and the owner confirmed the break is not a problem.
- Out of scope: a custom sign-in domain (needs a us-east-1 certificate in a base stack); MFA, social or federated sign-in, sign-up, and password reset beyond managed login's defaults; roles, groups or any authorisation beyond "a signed-in user of this environment"; creating the owner's and QA users (done by hand after deploy); styling; e2e tests. No new dependencies; base stacks, `infra/config.ts`, `infra/bin/`, `infra/scripts/`, manifests and lockfile stay unchanged.

Requirements are scoped to what is observable from outside: stack assertions for pool and client settings, HTTP behaviour for the API, rendered UI for the web app, and database rows for users. The table name `app.users` and `/config.json` are named because the issue fixes them as external interfaces; the `/me` contract must hold at least the user id and email; any further fields are left to design. The owner decided that `GET /me` fails when the userInfo call fails; the spec requires a 5xx status and no database change, and leaves the exact status code to design, since the owner fixed only that the call fails. The requirement count is at the 10-delta limit, so new behaviour was added as scenarios of existing requirements.

Complexity is `large`: it adds a capability, new infrastructure (user pool, domain, authorizer, deploy-time config) and touches auth and security, which `openspec/config.yaml` defines as large.

## Capabilities

### New Capabilities

- `auth`: per-environment admin-created users, sign-in and sign-out in the web app with silent renewal, a token-protected API with a public health check, the `GET /me` route, users as database rows, and the runtime auth configuration of the web app. It is listed in the project context and the brief, so it needs no new owner decision; it has no spec yet, so the delta starts with a Purpose.

### Modified Capabilities

## Impact

- `infra/src/app-stack.ts`, `infra/src/app/**`: user pool, Cognito domain, public app client, JWT authorizer on the HTTP API, `GET /me` route and Lambda, `/config.json` in the web bucket deployment; `infra/test/**` CDK assertions.
- `app/api`: `GET /me` handler, which makes an outbound HTTPS call to the pool's userInfo endpoint, new migration creating `app.users`; tests on PGlite with a faked userInfo endpoint (no AWS).
- `app/contracts`: the `GET /me` response contract.
- `app/web`: sign-in/sign-out with `oidc-client-ts` (already a dependency), runtime config loading, bearer token on API calls; tests with happy-dom and a faked OIDC client.
- Systems: Amazon Cognito in eu-central-1 per environment. The owner creates users by hand with `aws cognito-idp admin-create-user` after deploy.
