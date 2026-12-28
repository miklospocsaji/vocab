## ADDED Requirements

### Requirement: Signed-in pages share a header with an Account menu
Every page for a signed-in user, except a practice session and its result, SHALL have a header with "Kindle Vocab", linking to the trajectory list, and an "Account" menu. The menu SHALL be closed at first, open on a press, and close on a press outside it or on Escape. It SHALL hold the email address, the version, the API's health and "Sign out", which SHALL NOT be shown anywhere else on the page.

#### Scenario: Header is on the list and on a trajectory's page
- **WHEN** a signed-in user opens the trajectory list, and then a trajectory's page
- **THEN** each page has a header with "Kindle Vocab" and "Account"

#### Scenario: App name links to the list
- **WHEN** a signed-in user on a trajectory's page follows "Kindle Vocab" in the header
- **THEN** the trajectory list is shown

#### Scenario: Practice session has no header
- **WHEN** a signed-in user opens a practice session, and then ends it and sees its result
- **THEN** neither view has the "Kindle Vocab" link or the "Account" menu

#### Scenario: Account menu is closed at first
- **WHEN** a signed-in user's trajectory list is shown and "Account" has not been pressed
- **THEN** no email address, "Version:" line, "API:" line or "Sign out" is visible

#### Scenario: Account menu opens on a press
- **WHEN** a signed-in user with the email address `reader@example.com` presses "Account", and `GET /health` answered `ok` with `commit` `3a0ec98f12d4b7e6a9c0`
- **THEN** the menu shows "reader@example.com", "Version: 3a0ec98", "API: ok" and "Sign out"

#### Scenario: Press outside closes the Account menu
- **WHEN** the "Account" menu is open and the user presses anywhere outside it
- **THEN** the menu is closed

#### Scenario: Escape closes the Account menu
- **WHEN** the "Account" menu is open and the user presses Escape
- **THEN** the menu is closed

#### Scenario: Header fits a phone
- **WHEN** the trajectory list and a trajectory's page are rendered at 390 × 844 with touch input, each with the "Account" menu open and a 60-character email address
- **THEN** the header and the menu are no wider than the screen, the address wraps, and "Kindle Vocab", "Account" and "Sign out" are each at least 44px high

## MODIFIED Requirements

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
