# navigation Specification

## Purpose
The app's frame, shared by its pages: the header that a signed-in user moves around the app with, its "Account" menu, and the size every control has on a phone.

## Requirements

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

### Requirement: Controls are at least 44px high on a phone
On a phone, at 390 × 844 with touch input, every control that can be pressed SHALL be at least 44px high on every page of the web app. Controls are links, buttons, selects, text fields, file fields and checkboxes.

#### Scenario: Trajectory page controls are 44px high on a phone
- **WHEN** a trajectory's page with its upload, its "Practice" section with a set, its word table and an opened word is rendered at 390 × 844 with touch input
- **THEN** every link, button, select, field and checkbox on it, including "<<<" and the "Kindle vocab.db" file field, is at least 44px high

#### Scenario: Practice controls are 44px high on a phone
- **WHEN** a practice session is rendered at 390 × 844 with touch input, before the answer, with the meaning shown, and after the end with its result
- **THEN** every button and link in each view is at least 44px high
