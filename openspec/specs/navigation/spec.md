# navigation Specification

## Purpose
The app's frame, shared by its pages: the header that a signed-in user moves around the app with, its "Account" menu, and the size every control has on a phone.

## Requirements

### Requirement: Signed-in pages share a header with an Account menu
Every page for a signed-in user, except a practice session and its result, SHALL have a header with "Kindle Vocab", linking to the trajectory list, and an "Account" menu. The menu SHALL be closed at first, open on a press, and close on a press outside it, on Escape or when the page changes. It SHALL hold the email address, the version, the API's health and "Sign out", which SHALL NOT be shown anywhere else on the page.

#### Scenario: Header is on the list and on a trajectory's page
- **WHEN** a signed-in user opens the trajectory list, and then a trajectory's Practice, Words and Upload pages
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

#### Scenario: Following the app name with the keyboard closes the Account menu
- **WHEN** the "Account" menu is open on a trajectory's page and the user moves the focus to "Kindle Vocab" and presses Enter
- **THEN** the trajectory list is shown and the menu is closed

#### Scenario: Following a tab with the keyboard closes the Account menu
- **WHEN** the "Account" menu is open on a trajectory's Practice page and the user moves the focus to the tab "Words" and presses Enter
- **THEN** the Words page is shown and the menu is closed

#### Scenario: Browser's Back closes the Account menu
- **WHEN** a signed-in user went from the trajectory list to a trajectory's page, opens the "Account" menu and goes back with the browser
- **THEN** the trajectory list is shown and the menu is closed

#### Scenario: Header fits a phone
- **WHEN** the trajectory list and a trajectory's page are rendered at 390 × 844 with touch input, each with the "Account" menu open and a 60-character email address
- **THEN** the header and the menu are no wider than the screen, the address wraps, and "Kindle Vocab", "Account" and "Sign out" are each at least 44px high

### Requirement: Controls are at least 44px high on a phone
On a phone, at 390 × 844 with touch input, every control that can be pressed SHALL be at least 44px high on every page of the web app. Controls are links, buttons, selects, text fields, file fields and checkboxes.

#### Scenario: Trajectory page controls are 44px high on a phone
- **WHEN** a trajectory's Practice page with a set and an open delete confirmation, its Words page with the word table and an opened word, and its Upload page with an upload's result are rendered at 390 × 844 with touch input
- **THEN** every link, button, select, field and checkbox on them, including "All trajectories", the three tabs, "See the words" and the "Kindle vocab.db" file field, is at least 44px high

#### Scenario: Practice controls are 44px high on a phone
- **WHEN** a practice session is rendered at 390 × 844 with touch input, before the answer, with the meaning shown, and after the end with its result
- **THEN** every button and link in each view is at least 44px high

### Requirement: A trajectory has Practice, Words and Upload pages with tabs
A trajectory SHALL have three pages: Practice, at `/trajectories/<id>`, with its practice sets; Words, at `/trajectories/<id>/words`, with the filters, the translation run and the word table; and Upload, at `/trajectories/<id>/upload`, with the upload and its result. Each SHALL have tabs to all three, marking the current one, also for a screen reader. They SHALL be in the header from 760px wide, and otherwise at the bottom of the screen, covering no content.

#### Scenario: Each page holds only its own content
- **WHEN** a signed-in user opens Practice, Words and Upload of a trajectory that has translated words and a practice set
- **THEN** only Practice has the set and the "New set" form, only Words has the book filter, the sort, the translate actions and the word table, and only Upload has the "Kindle vocab.db" file field

#### Scenario: Tabs open the three pages
- **WHEN** a signed-in user on a trajectory's Practice page follows the tab "Words", then "Upload", then "Practice"
- **THEN** that trajectory's Words, Upload and Practice pages are shown in turn, at `/trajectories/<id>/words`, `/trajectories/<id>/upload` and `/trajectories/<id>`, without a page reload

#### Scenario: Current tab is marked
- **WHEN** a signed-in user opens a trajectory's Words page
- **THEN** the tab "Words" looks different from the other two and is announced to a screen reader as the current page, and "Practice" and "Upload" are not

#### Scenario: Tabs are in the header on a wide screen
- **WHEN** a trajectory's Practice, Words and Upload pages are rendered 760px wide
- **THEN** the three tabs are shown in the header, and there are no tabs at the bottom of the screen

#### Scenario: Tabs are at the bottom of a phone screen
- **WHEN** a trajectory's Practice, Words and Upload pages are rendered at 390 × 844 with touch input
- **THEN** the three tabs are shown at the bottom of the screen without scrolling, no wider than the screen, and the header has no tabs

#### Scenario: Bottom tabs cover no content
- **WHEN** a trajectory's Practice, Words and Upload pages, each longer than the screen, are rendered at 390 × 844 and scrolled to the end
- **THEN** the last text or control of each page is fully visible above the tabs

#### Scenario: Old address with a book opens Practice
- **WHEN** a signed-in user opens `/trajectories/<id>?book=<book id>&sort=az&page=2`
- **THEN** that trajectory's Practice page is shown as at `/trajectories/<id>`, with no word table and no error

#### Scenario: Other pages have no trajectory tabs
- **WHEN** a signed-in user opens the trajectory list, and then a practice session
- **THEN** neither page has the tabs "Practice", "Words" and "Upload"
