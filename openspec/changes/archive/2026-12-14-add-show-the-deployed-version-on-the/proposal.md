# Proposal

## Why

After a deploy, nothing in the web app says which version is running. `GET /health` already returns the commit the API was deployed from, and the home page already calls it, but shows only the database's state. Showing the short commit to a signed-in user lets the owner see at a glance what is being tried on `test` or used in production, without adding a call or changing the API.

## What Changes

- A signed-in user sees a line "Version: <short commit>" on the home page, where the short commit is the first 7 characters of the `commit` in the `GET /health` response (a shorter commit is shown whole).
- The value comes from the health call the home page already makes; no second call is added.
- The line is shown for any response that validates against the existing health contract, including one whose `database` is `unavailable` (the 503 response carries the same shape).
- While the health call is in progress, or when it gives no valid response, the line is not shown. The existing "API:" line keeps its current behaviour.
- A signed-out visitor does not see the line; the sign-in screen stays exactly as the `auth` spec describes it.
- The line fits a phone (390 × 844) as well as a desktop, with nothing overflowing sideways.
- Out of scope: a link to the commit, the branch or the deploy time; a separate version for the web app's own files (web app and API deploy together); styling; any change to the API, the contracts, the infrastructure, package manifests or the lockfile; new dependencies.

## Capabilities

### New Capabilities

### Modified Capabilities

- `auth`: it describes what a signed-in user sees on the home page versus a signed-out visitor, so the version line, shown only to signed-in users, belongs here (as the issue states). The change is added as a new requirement rather than modifying "Signed-in users see their email and can sign out", so existing scenarios stay as they are. The signed-out requirement is not modified: its "nothing else" already excludes the version line.

## Impact

- Code: the web app's home page and its health call handling in `app/web/src`, with tests in `app/web/test` (Vitest, happy-dom, stubbed `fetch`).
- APIs and contracts: none changed; the existing `GET /health` response and its contract already carry `commit`.
- Infrastructure, dependencies, manifests, lockfile: unchanged.
- Complexity is `small`: one capability, no schema or contract change. Although the capability is `auth`, the change does not alter sign-in, tokens or access control; it only displays public health data to users who are already signed in.
