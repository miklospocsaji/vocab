# Proposal

## Why

The home page shows only the name "Kindle Vocab", the API status and a sign-in or sign-out button. A first-time visitor cannot tell what the app does, so has no reason to sign in. One line under the heading that says what the app is for fixes that, before more features are added behind sign-in.

## What Changes

- The home page shows a paragraph with exactly the text `Practise the words you looked up on your Kindle.` directly under the "Kindle Vocab" heading.
- The paragraph shows in every state: signed out, signed in, while sign-in is loading or unavailable, and while the API state is still "checking".
- The existing requirement "Signed-out visitors see only the sign-in screen" says a signed-out visitor sees the name, health and "Sign in" button "and nothing else". It is modified to allow the tagline, since otherwise the new line would break it. Its scenarios stay, extended with the tagline.
- Out of scope: any other change to the page (heading, API status, sign-in and sign-out buttons, email, the "unavailable" message stay as they are), styling, translations, and any API, contract, database or infrastructure change.

## Capabilities

### New Capabilities

### Modified Capabilities

- `auth`: its spec owns what the home page shows signed in and signed out, which is the only place that describes the page. There is no capability for the general web shell; the issue does not justify a new one, so the tagline is specified here.

## Impact

- Code: the home page component in `app/web/src/App.tsx` and its tests in `app/web`.
- No API, contract (`app/contracts`), database, migration, dependency or infrastructure change. Sign-in, sign-out, tokens and the API's authorisation are untouched.
- Complexity is `small`: one capability, no schema or contract change. Although the delta lives in the `auth` spec, it changes no auth or security behaviour, only static text on the page, so the "anything touching auth" rule for `large` was judged not to apply (raised as an open question).
