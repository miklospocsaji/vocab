## ADDED Requirements

### Requirement: Signed-in users see the deployed version
A signed-in user SHALL see the line "Version: <short commit>" on the home page, where the short commit is the first 7 characters of the `commit` in the `GET /health` response, or the whole commit when it is shorter. The value SHALL come from the health call the home page already makes, with no additional request. The line SHALL be shown for any response that validates against the health contract, and not otherwise.

#### Scenario: Signed-in user sees the short commit
- **WHEN** a signed-in user's home page loads and `GET /health` answers a valid response with `commit` `3a0ec98f12d4b7e6a9c0`
- **THEN** the line "Version: 3a0ec98" is shown

#### Scenario: Version comes from the existing health call
- **WHEN** a signed-in user's home page loads and shows the version line
- **THEN** `GET /health` has been requested exactly once

#### Scenario: Version is shown when the database is unavailable
- **WHEN** a signed-in user's home page loads and `GET /health` answers 503 with a valid body whose `database` is `unavailable` and whose `commit` is `3a0ec98f12d4b7e6a9c0`
- **THEN** the line "Version: 3a0ec98" is shown, and the "API:" line shows the database as unavailable as it does today

#### Scenario: Short commit is shown as it is
- **WHEN** a signed-in user's home page loads and `GET /health` answers a valid response with `commit` `abc12`
- **THEN** the line "Version: abc12" is shown

#### Scenario: No version while the health call runs
- **WHEN** a signed-in user's home page is shown and `GET /health` has not answered yet
- **THEN** no "Version:" line is shown, and the "API:" line shows the checking state as it does today

#### Scenario: No version without a valid health response
- **WHEN** a signed-in user's home page loads and `GET /health` fails, gives no answer, or answers a body that does not validate against the health contract
- **THEN** no "Version:" line is shown, and the "API:" line behaves as it does today

#### Scenario: Signed-out visitor sees no version
- **WHEN** the web app loads with no session and `GET /health` answers a valid response
- **THEN** no "Version:" line is shown, and the screen shows only the app's name, the API's health and a "Sign in" button

#### Scenario: Version line fits a phone
- **WHEN** a signed-in user's home page with the version line is rendered at 390 × 844
- **THEN** no element is wider than the screen
