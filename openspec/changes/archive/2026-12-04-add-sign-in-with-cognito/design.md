# Design

## Overview

The app stack gains an `Auth` construct: one Cognito user pool per environment (admin-only, email sign-in), a Cognito domain `vocab-<env>`, and a public app client (code flow, `openid` + `email`, callback and sign-out URL = the web origin). The HTTP API gets that pool as its **default** JWT authorizer, so every route is protected unless it opts out; `GET /health` opts out with `HttpNoneAuthorizer`. A new `GET /me` Lambda reads the `sub` from the authorizer's claims, calls the pool's userInfo endpoint with the caller's bearer token, then upserts `app.users` in one statement. The web bucket deployment adds `config.json` with `Source.jsonData`, whose CloudFormation tokens (pool id, client id) are filled in by the deployment custom resource at deploy time, so synth stays offline (ADR 0006). The web app loads `/config.json`, builds an `oidc-client-ts` `UserManager` from it through an injectable factory (faked in tests), and sends the access token on every API call but `/health`.

## Components

### `infra/src/app/auth.ts` (new): `Auth` construct

- Props: `{ environmentName: EnvironmentName; webOrigin: string; retain: boolean }`.
- `UserPool`: `selfSignUpEnabled: false` (→ `AllowAdminCreateUserOnly: true`), `signInAliases: { email: true }` (→ `UsernameAttributes: ["email"]`), `autoVerify: { email: true }`, `accountRecovery: EMAIL_ONLY`, `featurePlan: ESSENTIALS`. Prod: `removalPolicy: RETAIN`, `deletionProtection: true`; test: `removalPolicy: DESTROY`, `deletionProtection: false`. Admin-created users get a temporary password and Cognito's `FORCE_CHANGE_PASSWORD` state, so the new password at first sign-in is Cognito's default; nothing extra to configure.
- `UserPoolDomain` via `pool.addDomain("Domain", { cognitoDomain: { domainPrefix: "vocab-" + environmentName }, managedLoginVersion: NEWER_MANAGED_LOGIN })`, plus a `CfnManagedLoginBranding` for the client with `useCognitoProvidedValues: true` (managed login v2 shows an error page without a branding resource).
- `UserPoolClient`: `generateSecret: false`, `oAuth: { flows: { authorizationCodeGrant: true }, scopes: [OPENID, EMAIL], callbackUrls: [webOrigin], logoutUrls: [webOrigin] }`, `supportedIdentityProviders: [COGNITO]`, `preventUserExistenceErrors: true`, default token validity (access 1 h, refresh 30 days). `authFlows` left unset, so the refresh-token flow the web app needs stays enabled. Cognito enforces PKCE for public clients through the code flow; the web app always sends it (oidc-client-ts default).
- Public readonly fields: `userPool`, `client`, `issuerUrl` (`userPool.userPoolProviderUrl`), `clientId` (`client.userPoolClientId`), `cognitoDomain` (`${domain.domainName}.auth.${Stack.of(this).region}.amazoncognito.com`, built from the domain's token so anything using it depends on the domain), `userInfoUrl` (`https://${cognitoDomain}/oauth2/userInfo`).
- The pool is unrelated to `Migrations`: resetting the test database drops only the `app` schema, so the pool is never replaced or modified by it.

### `infra/src/app/api.ts` (changed)

- New prop `auth: { issuerUrl: string; clientId: string; userInfoUrl: string }`.
- `HttpApi` gets `defaultAuthorizer: new HttpJwtAuthorizer("Jwt", issuerUrl, { jwtAudience: [clientId] })` (from `aws-cdk-lib/aws-apigatewayv2-authorizers`). API Gateway accepts a Cognito access token when its `client_id` claim matches the audience (access tokens carry no `aud`), and checks issuer, signature and expiry itself: no Lambda involved, 401 before any integration. CORS preflight is answered by API Gateway and is unaffected.
- `/health` route: `authorizer: new HttpNoneAuthorizer()`; otherwise unchanged.
- New `MeFunction` (`app/api/src/handlers/me.ts`), env `{ ...database.environment, USERINFO_URL }`, granted the database; route `GET /me` with the default authorizer. Outside the VPC (ADR 0007), so it reaches the Cognito domain.

### `infra/src/app/web.ts` (changed)

- New prop `runtimeConfig: Record<string, string>`; the `BucketDeployment` sources become `[Source.asset(webDist), Source.jsonData("config.json", runtimeConfig)]`. `jsonData` with tokens emits deploy-time markers the custom resource substitutes; no AWS call at synth. The existing `/*` invalidation covers it.

### `infra/src/app-stack.ts` (changed)

- Creates `Auth` first, with `webOrigin = "https://" + environment.web` and `retain: prod`, then `Web` with `runtimeConfig: { issuerUrl, clientId, cognitoDomain }` (keys of the `WebConfig` contract), then `Api` with `auth`. Adds outputs `UserPoolId` and `UserPoolClientId` (fixed logical ids) so the owner can run `admin-create-user` without the console.
- `infra` cannot depend on `@vocab/contracts` (manifests stay unchanged), so the `runtimeConfig` keys are typed locally; `infra/test` asserts the exact key set, which keeps it aligned with `WebConfig`.

### `app/api` (changed)

- `src/migrations/0001-create-users.ts`: exports `{ id: "0001-create-users", sql }`, appended to `migrations`:
  `CREATE TABLE app.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sub text NOT NULL UNIQUE, email text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`. `gen_random_uuid()` is built in from Postgres 13 and in PGlite.
- `src/userinfo.ts`: `fetchUserInfo(url: string, accessToken: string, fetchFn?: typeof fetch): Promise<{ sub: string; email: string }>` — `GET url` with `Authorization: Bearer <token>`, `AbortSignal.timeout(5000)`; throws `UserInfoError` on a network error, timeout, non-2xx status, or a body failing a local zod schema (`sub`, `email`). The schema is internal to `app/api`, not a contract.
- `src/handlers/me.ts`:
  - `getMe(db: Db, caller: { sub: string; accessToken: string }, userInfo: (accessToken: string) => Promise<{ sub: string; email: string }>): Promise<MeResult>` where `MeResult` is `{ statusCode: 200 | 502 | 500; headers; body }`.
  - Order: call userInfo first; on failure, or if its `sub` differs from the token's, answer **502** with `{ "message": "user info unavailable" }` and touch no row. Then one statement: `INSERT INTO app.users (sub, email) VALUES (:sub, :email) ON CONFLICT (sub) DO UPDATE SET email = EXCLUDED.email RETURNING id, email`, which is atomic under concurrent first calls and replaces a changed email.
  - The user id never changes on update. `id` gets its value from `DEFAULT gen_random_uuid()` only when a new row is inserted. On a conflict Postgres does not insert: it updates the existing row, and only the columns in `SET` change. `SET` holds only `email`, so `id`, `sub` and `created_at` keep their stored values, and `RETURNING id` returns the existing id. The UUID that the failed insert would have generated is thrown away. The handler never writes `id`, and no other statement in this change updates `app.users`. The "Later calls return the same user id" and "Changed email is updated" tests assert that the returned id equals the id stored before the second call.
  - Body is `MeResponse.parse({ userId: id, email })`, 200, `cache-control: no-store`. A database error answers 500.
  - `handler(event: APIGatewayProxyEventV2WithJWTAuthorizer)`: `sub` from `event.requestContext.authorizer.jwt.claims.sub`, token from the `authorization` header minus `Bearer `; Data API `Db` built once per container, as in `health.ts`.
- Tests: PGlite with all migrations, a fake `userInfo` function (and `fetchUserInfo` against a stubbed `fetch` asserting the bearer header).

### `app/contracts` (changed)

- `MeResponse` and `WebConfig` in `src/auth.ts`, exported from `index.ts`.

### `app/web` (changed)

- `src/config.ts`: `loadConfig(fetchFn = fetch): Promise<WebConfig>` — `GET /config.json` with `cache: "no-store"`, parsed with `WebConfig`.
- `src/auth.ts`:
  - `type AuthClient = Pick<UserManager, "getUser" | "signinRedirect" | "signinCallback" | "signinSilent" | "signoutRedirect" | "removeUser" | "events">` and `type CreateAuthClient = (settings: UserManagerSettings) => AuthClient`; the real factory is `(s) => new UserManager(s)`, tests pass a fake.
  - `authSettings(config: WebConfig, origin: string): UserManagerSettings`: `authority: issuerUrl`, `client_id: clientId`, `redirect_uri` and `post_logout_redirect_uri: origin`, `response_type: "code"`, `scope: "openid email"`, `automaticSilentRenew: true`, `userStore: new WebStorageStateStore({ store: localStorage })`, and `metadataSeed: { end_session_endpoint: "https://" + cognitoDomain + "/logout" }` because Cognito's discovery document has no end-session endpoint.
  - `signOut(client, config, origin)`: `client.signoutRedirect({ extraQueryParams: { client_id: config.clientId, logout_uri: origin } })`; oidc-client-ts removes the stored user before redirecting, and Cognito's `/logout` (with `client_id` and `logout_uri`) ends its session cookie. `client_id` is passed explicitly because oidc-client-ts leaves it out when it sends the stored ID token as `id_token_hint`, and Cognito then answers 400.
- `src/AuthProvider.tsx`: React context holding `{ state: "loading" | "signed-out" | "signed-in" | "unavailable", email?, signIn(), signOut(), getAccessToken() }`. On start: load config, create the client; if the URL holds `code` and `state`, `signinCallback()` then `history.replaceState` to `/`; else `getUser()`, and if expired, `signinSilent()`. Then `GET /me` for the email. `events.addSilentRenewError` and any failed `signinSilent` → `removeUser()` and state `signed-out`. `getAccessToken()` reads `getUser()` at call time, so calls after a renewal carry the new token. If `/config.json` fails, state is `unavailable`: the page shows the name, health and a disabled "Sign in" with a short message.
- `src/api.ts`: `fetchHealth` unchanged (no `Authorization`); new `fetchMe(accessToken: string, signal?): Promise<MeResponse>` sending `Authorization: Bearer <token>`, parsed with `MeResponse`. Every later authenticated call follows the `fetchMe` pattern.
- `src/App.tsx`: the page shows "Kindle Vocab" and the health status always; signed-out: a "Sign in" button only; signed-in: the email and a "Sign out" button.
- `src/main.tsx`: wraps `App` in `AuthProvider` with the real factory; tests render `AuthProvider` with a fake factory and a stubbed `fetch`.

## Contracts

- `app/contracts/src/auth.ts` (new): `MeResponse` (`{ userId: uuid, email }`, strict) and `WebConfig` (`{ issuerUrl, clientId, cognitoDomain }`, unknown keys stripped).
- `app/contracts/src/index.ts`: exports both. Existing exports are unchanged; no breaking contract change. (The HTTP-level break, 401 on non-health routes, has no current route affected.)

## Decisions that need an ADR

1. **Default JWT authorizer on the HTTP API, with health opting out.** Options: (a) default authorizer on the API, `HttpNoneAuthorizer` on `/health`; (b) attach the authorizer per route. Chosen (a): a future route is protected unless someone opts it out on purpose, which matches "every route except health" and fails safe.
2. **Run-time web config via `Source.jsonData` in the same bucket deployment.** Options: (a) `jsonData` with deploy-time tokens; (b) a script after deploy reading stack outputs and uploading (needs `infra/scripts/`, out of bounds, and a second step); (c) SSM lookups at synth (breaks ADR 0006); (d) build-time `VITE_` variables (ids unknown until after a deploy). Chosen (a): one deploy, no lookups, written by the deployment that uploads the build.
3. **App user id separate from `sub`, email from userInfo, upserted by `GET /me`.** The owner already decided the id and the email source; the ADR records them with the single-statement upsert and the userInfo-before-write order, which give the "fail and change nothing" rule and safety under concurrent first calls.
4. **Managed login v2 on the Essentials feature plan** rather than the classic hosted UI on Lite. Options: (a) `NEWER_MANAGED_LOGIN` + `CfnManagedLoginBranding` with Cognito's defaults, Essentials (free up to 10,000 MAU); (b) classic hosted UI, Lite. Chosen (a) because the issue asks for "managed login" and classic is the legacy page. The owner accepted Essentials. With a handful of users it stays inside the 10,000 MAU free tier, which the account's pools share. The design uses no Essentials feature that costs extra, and the page keeps Cognito's default look until a later change sets the branding.
5. **Tokens in `localStorage`** rather than oidc-client-ts's default `sessionStorage`: the PWA keeps its session across tab and app restarts. The cost is exposure to XSS, which is limited by the short access token (1 h) and no third-party scripts.

## Risks

- **Cognito sign-out is not standard OIDC**: no `end_session_endpoint` in discovery and required `client_id` and `logout_uri` parameters. Limited by seeding the endpoint and passing both explicitly; a web test runs the real `UserManager` with a stored ID token and asserts the logout URL and that the user is removed.
- **`logout_uri` and `redirect_uri` must match the registered URLs exactly** (no trailing slash). The web app uses `window.location.origin`, which has none, and the stack registers `https://<web>` with none; the CDK test asserts the exact strings.
- **Drift between `config.json` keys written by infra and `WebConfig`** (infra cannot import contracts). Limited by an infra test asserting the exact key set and a web test parsing a sample with `WebConfig`.
- **Prod pool accidentally replaced** by a property change that needs replacement (such as sign-in aliases): `deletionProtection` makes CloudFormation fail instead of deleting, and `RETAIN` keeps it on stack deletion. A test asserts both.
- **userInfo latency or outage** makes `GET /me` slow or 502: a 5 s timeout within the Lambda's 10 s timeout; the authorizer is unaffected, so other routes keep working.
- **Local `vite dev` has no `/config.json`** (adding `app/web/public/` is outside the allowed paths): the app shows the `unavailable` state rather than crashing; sign-in works only on deployed environments for now.
- **Test cannot reach prod**: each stack creates its own pool and the client's callback is the environment's own origin; tests assert neither template references the other pool.

## Open questions

None.
