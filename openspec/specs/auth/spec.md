# auth Specification

## Purpose
Knowing who is calling: admin-created Cognito users per environment, sign-in and sign-out in the web app, an API that refuses callers without a valid token, and users as database rows so later features can own data per user.

## Requirements

### Requirement: Each environment has its own admin-only user pool
The app stack SHALL create one Cognito user pool per environment, in eu-central-1. Self sign-up SHALL be disabled; users SHALL be created by an administrator, sign in with their email address and a password, and set a new password at first sign-in.

#### Scenario: Test and prod stacks each define their own user pool
- **WHEN** the `test` and `prod` app stacks are synthesised
- **THEN** each template defines exactly one user pool, and neither template references the other environment's pool

#### Scenario: Self sign-up is disabled
- **WHEN** the app stack is synthesised
- **THEN** the user pool allows only administrators to create users and uses the email address as the sign-in name

### Requirement: The prod user pool survives stack deletion
The prod user pool SHALL be retained when its stack is deleted and SHALL have deletion protection. The test user pool SHALL be destroyed with its stack. Rebuilding the test database on a deploy SHALL NOT replace or modify the pool.

#### Scenario: Prod pool is retained and protected
- **WHEN** the `prod` app stack is synthesised
- **THEN** the user pool has a retain deletion policy and deletion protection enabled

#### Scenario: Test pool is destroyed with its stack
- **WHEN** the `test` app stack is synthesised
- **THEN** the user pool has a delete deletion policy and no deletion protection

### Requirement: Sign-in uses managed login with PKCE on the environment's origin
Each pool SHALL have a Cognito domain with the prefix `vocab-test` or `vocab-prod`, and a public app client without a secret, allowing only the authorization code flow with the `openid` and `email` scopes, with PKCE from the web app. The only callback and sign-out URL SHALL be the environment's own web origin.

#### Scenario: App client is public and code-flow only
- **WHEN** the app stack is synthesised
- **THEN** the app client has no secret, allows only the authorization code grant, and its allowed scopes include `openid` and `email`

#### Scenario: Cognito domain prefix names the environment
- **WHEN** the `test` and `prod` app stacks are synthesised
- **THEN** the test pool's Cognito domain prefix is `vocab-test` and the prod pool's is `vocab-prod`

#### Scenario: Callback and sign-out URLs are the environment's origin only
- **WHEN** the `test` and `prod` app stacks are synthesised
- **THEN** the test client's only callback and sign-out URL is `https://test.vocab.logtion.app` and the prod client's only callback and sign-out URL is `https://vocab.logtion.app`

### Requirement: Signed-out visitors see only the sign-in screen
A visitor who is not signed in SHALL see, at any address, the app's name, the sentence "His meticulous paperwork and notes were arrayed in front of him." with "meticulous" marked, "Practise the words you looked up on your Kindle.", a "Sign in" button and the API's health, and nothing else. Pressing "Sign in" SHALL start the managed login redirect. When sign-in is unavailable, "Sign-in is not available right now." SHALL be shown and "Sign in" SHALL be disabled.

#### Scenario: Signed-out visitor sees name, health and sign-in button
- **WHEN** the web app loads with no session
- **THEN** it shows the app's name, "Practise the words you looked up on your Kindle.", the API's health and a "Sign in" button, and no email address, "Account" menu or "Sign out" button

#### Scenario: Sign-in page shows the marked book sentence
- **WHEN** the web app loads with no session
- **THEN** "His meticulous paperwork and notes were arrayed in front of him." is shown, and only the word "meticulous" in it is marked

#### Scenario: Sign-in page is shown at any address
- **WHEN** a signed-out visitor opens `/`, a trajectory's address, a practice session's address, or an address the app has no page for
- **THEN** each shows the same sign-in page, with the API's health

#### Scenario: Sign in starts the managed login redirect
- **WHEN** a signed-out visitor presses "Sign in"
- **THEN** the OIDC client starts a sign-in redirect

#### Scenario: Unavailable sign-in disables the button
- **WHEN** the web app loads and `/config.json` cannot be read
- **THEN** "Sign-in is not available right now." is shown and the "Sign in" button is disabled

#### Scenario: Sign-in page fits a phone
- **WHEN** the sign-in page, with and without "Sign-in is not available right now.", is rendered at 390 × 844 with touch input
- **THEN** no element is wider than the screen, and "Sign in" is at least 44px high

### Requirement: Signed-in users see their email and can sign out
After sign-in the web app SHALL call `GET /me` and show the returned email address and a "Sign out" button in the "Account" menu. Signing out SHALL end the session in Cognito as well as in the browser.

#### Scenario: Signed-in user sees email from GET /me
- **WHEN** the web app loads with a valid session, `GET /me` returns an email address, and the user opens the "Account" menu
- **THEN** the menu shows that email address and a "Sign out" button, and the page has no "Sign in" button

#### Scenario: Sign out ends the Cognito session
- **WHEN** a signed-in user opens the "Account" menu and presses "Sign out"
- **THEN** the browser session is removed and the OIDC client starts a sign-out redirect to Cognito

### Requirement: Expired tokens are renewed silently
An expired access token SHALL be renewed with the refresh token without user interaction. When renewal fails, the user SHALL be signed out and see the "Sign in" button again.

#### Scenario: Expired token is renewed without user action
- **WHEN** the access token expires and renewal with the refresh token succeeds
- **THEN** the user stays signed in and later API calls carry the new access token

#### Scenario: Failed renewal signs the user out
- **WHEN** the access token expires and renewal fails
- **THEN** the session is removed and the "Sign in" button is shown

### Requirement: The web app sends the access token to the API
The web app SHALL send the current access token as `Authorization: Bearer <token>` with every API call except `GET /health`, and SHALL send no token to `GET /health`.

#### Scenario: API calls carry the bearer token
- **WHEN** a signed-in user's web app calls `GET /me`
- **THEN** the request has an `Authorization` header of `Bearer ` followed by the current access token

#### Scenario: Health call carries no token
- **WHEN** the web app calls `GET /health`
- **THEN** the request has no `Authorization` header

### Requirement: The API requires a valid token except on health
Every API route except `GET /health` SHALL require a valid access token from the environment's own user pool and app client, checked by the HTTP API's JWT authorizer. A request without a valid token SHALL get 401 and SHALL NOT reach a Lambda. `GET /health` SHALL stay public and unchanged.

#### Scenario: Every route but health has the JWT authorizer
- **WHEN** the app stack is synthesised
- **THEN** every route except `GET /health` uses a JWT authorizer whose issuer is the environment's own pool and whose audience is its app client, and `GET /health` has no authorizer

#### Scenario: Health stays public
- **WHEN** `GET /health` is called without an `Authorization` header
- **THEN** it answers as before this change

### Requirement: GET /me returns the caller as an app user
`GET /me` SHALL return at least the caller's app user id and email, as a contract in `app/contracts`. It SHALL get the email from the pool's userInfo endpoint with the caller's access token. A first call SHALL create the caller's `app.users` row (generated UUID user id, unique `sub`, email); later calls with that `sub` SHALL return the same id and SHALL update the stored email when it changed. When the userInfo call fails, `GET /me` SHALL fail and change no row.

#### Scenario: First call creates the user row
- **WHEN** `GET /me` is called with a token whose `sub` has no row in `app.users`
- **THEN** one row with that `sub` and the email from userInfo is created, and the response holds its user id and email and validates against the contract

#### Scenario: User id is a generated UUID
- **WHEN** `GET /me` creates a caller's row
- **THEN** the returned user id is a UUID and differs from the token's `sub`

#### Scenario: Email comes from the userInfo endpoint
- **WHEN** `GET /me` is called and the pool's userInfo endpoint answers an email address for the caller's access token
- **THEN** the userInfo endpoint was called with that access token as a bearer token, and the response holds the email address it answered

#### Scenario: Later calls return the same user id
- **WHEN** `GET /me` is called twice with tokens carrying the same `sub`
- **THEN** both responses hold the same user id and `app.users` holds one row for that `sub`

#### Scenario: Changed email is updated
- **WHEN** `GET /me` is called for a `sub` that already has a row and userInfo answers a different email address than the stored one
- **THEN** the row's email is replaced by the new address, the user id is unchanged, and the response holds the new address

#### Scenario: Different subjects get different user ids
- **WHEN** `GET /me` is called with tokens carrying two different `sub` values
- **THEN** the two responses hold different user ids

#### Scenario: Failed userInfo call fails GET /me
- **WHEN** `GET /me` is called and the pool's userInfo endpoint fails (an error status, or no answer)
- **THEN** `GET /me` responds with a server error (5xx) status and no user body, and no row in `app.users` is created or changed

#### Scenario: Users table comes from a new migration
- **WHEN** all migrations are applied to an empty database
- **THEN** `app.users` exists with a unique constraint on `sub`, and no earlier migration file has changed

### Requirement: Auth settings are read at run time from config.json
The web app SHALL read the issuer URL, client id and Cognito domain at run time from `/config.json`, which the deployment that uploads the build SHALL write into the web bucket. They SHALL NOT be build-time `VITE_` variables. Synth SHALL make no AWS calls.

#### Scenario: Deployment writes config.json with the pool's settings
- **WHEN** the `test` app stack is synthesised
- **THEN** the web bucket deployment includes a `/config.json` holding the test pool's issuer URL, app client id and Cognito domain

#### Scenario: Web app uses settings from config.json
- **WHEN** the web app starts and `/config.json` returns an issuer URL, client id and Cognito domain
- **THEN** the OIDC client is configured with exactly those values

### Requirement: Signed-in users see the deployed version
A signed-in user SHALL see the line "Version: <short commit>" in the "Account" menu, where the short commit is the first 7 characters of the `commit` in the `GET /health` response, or the whole commit when it is shorter. The value SHALL come from the health call made for the menu's "API:" line, with no additional request. The line SHALL be shown for any response that validates against the health contract, and not otherwise.

#### Scenario: Signed-in user sees the short commit
- **WHEN** a signed-in user opens the "Account" menu and `GET /health` answered a valid response with `commit` `3a0ec98f12d4b7e6a9c0`
- **THEN** the line "Version: 3a0ec98" is shown

#### Scenario: Version comes from the existing health call
- **WHEN** a signed-in user loads the trajectory list, opens the "Account" menu, closes it and opens it again
- **THEN** the version line is shown and `GET /health` has been requested exactly once

#### Scenario: Version is shown when the database is unavailable
- **WHEN** a signed-in user opens the "Account" menu and `GET /health` answered 503 with a valid body whose `database` is `unavailable` and whose `commit` is `3a0ec98f12d4b7e6a9c0`
- **THEN** the lines "Version: 3a0ec98" and "API: unavailable" are shown

#### Scenario: Short commit is shown as it is
- **WHEN** a signed-in user opens the "Account" menu and `GET /health` answered a valid response with `commit` `abc12`
- **THEN** the line "Version: abc12" is shown

#### Scenario: No version while the health call runs
- **WHEN** a signed-in user opens the "Account" menu and `GET /health` has not answered yet
- **THEN** no "Version:" line is shown, and the "API:" line shows "API: checking"

#### Scenario: No version without a valid health response
- **WHEN** a signed-in user opens the "Account" menu and `GET /health` failed, gave no answer, or answered a body that does not validate against the health contract
- **THEN** no "Version:" line is shown, and the "API:" line shows "API: unavailable"

#### Scenario: Signed-out visitor sees no version
- **WHEN** the web app loads with no session and `GET /health` answers a valid response
- **THEN** the sign-in page shows the API's health and no "Version:" line

#### Scenario: Version line fits a phone
- **WHEN** a signed-in user's trajectory list with the "Account" menu open and the version line in it is rendered at 390 × 844
- **THEN** no element is wider than the screen
