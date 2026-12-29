## MODIFIED Requirements

### Requirement: Web app lists and creates trajectories
A signed-in user SHALL see a "Trajectories" heading on the home page and a row per trajectory with its name, its two languages by English name, and "Upload", a link to its Upload page. An empty list SHALL say what to do next. A "New trajectory" form, beside the list or below it on a phone, with the selects "Foreign language" and "Your language" (by default Hungarian), an optional "Name" and a "Create" button SHALL create a trajectory, which then appears in the list without a reload.

#### Scenario: Signed-in user sees their trajectories
- **WHEN** a signed-in user's home page loads and `GET /trajectories` returns two trajectories
- **THEN** a "Trajectories" heading is shown, with each trajectory's name, its two languages by English name, "Upload", "Rename" and "Delete"

#### Scenario: Upload in a row opens the trajectory's page
- **WHEN** a signed-in user follows "Upload" in a trajectory's row
- **THEN** that trajectory's Upload page is shown at `/trajectories/<id>/upload`, with its upload

#### Scenario: List has no file field
- **WHEN** a signed-in user's home page shows trajectories
- **THEN** it has no "Kindle vocab.db" file field

#### Scenario: Empty list shows a message
- **WHEN** a signed-in user's home page loads and `GET /trajectories` returns an empty list
- **THEN** "No trajectories yet. Create one for each language you read in, then upload your Kindle's words into it." is shown, with the "New trajectory" form

#### Scenario: Failed list request shows its message
- **WHEN** a signed-in user's home page loads and `GET /trajectories` answers an error with a message
- **THEN** that message is shown as the API sent it, and "No trajectories yet" is not shown

#### Scenario: Own language defaults to Hungarian
- **WHEN** a signed-in user's home page shows the "New trajectory" form
- **THEN** the "Your language" select has Hungarian selected

#### Scenario: Created trajectory appears without a reload
- **WHEN** a signed-in user chooses a foreign language and presses "Create", and the API answers 201
- **THEN** the new trajectory appears in the list without a page reload

#### Scenario: Refused create shows the API's message
- **WHEN** a signed-in user presses "Create" and the API answers 409 or 400 with a message
- **THEN** that message is shown as the API sent it

#### Scenario: Signed-out visitor sees no trajectories
- **WHEN** the web app loads with no session
- **THEN** no "Trajectories" heading, list or "New trajectory" form is shown, and `GET /trajectories` is not called

#### Scenario: New trajectory form is beside the list on a wide screen
- **WHEN** a signed-in user's home page with trajectories is rendered at 1280 × 800
- **THEN** the "New trajectory" form is to the right of the list

#### Scenario: Trajectory screen fits a phone
- **WHEN** a signed-in user's home page, with a trajectory whose 60-character name has no spaces, a row being renamed, an open delete confirmation and the "New trajectory" form, is rendered at 390 × 844 with touch input
- **THEN** no element is wider than the screen, the form is below the list, and every link, select, field and button is at least 44px high and can be tapped

### Requirement: Web app renames and deletes trajectories
Each listed trajectory SHALL have a "Rename" button and a "Delete" button. "Rename" turns the name into a field with "Save" and "Cancel"; closing it SHALL focus "Rename" again. If the API refuses a name, its message is shown and the field stays open. "Delete" SHALL ask below the row "Delete trajectory <name>? Its words, translations and practice go with it.", with "Yes, delete" and "Cancel", SHALL open no browser dialog, and SHALL call the API only after "Yes, delete".

#### Scenario: Rename saves the new name
- **WHEN** a signed-in user presses "Rename", enters a new name and presses "Save", and the API accepts it
- **THEN** the list shows the new name and the field is closed

#### Scenario: Save puts the focus back on Rename
- **WHEN** a signed-in user renames the second of two trajectories, presses "Save", and the API accepts the name
- **THEN** the focus is on the "Rename" button of the second trajectory's row

#### Scenario: Cancel keeps the old name
- **WHEN** a signed-in user presses "Rename", edits the name and presses "Cancel"
- **THEN** the old name is shown and no rename request is sent

#### Scenario: Cancel puts the focus back on Rename
- **WHEN** a signed-in user presses "Rename" on the second of two trajectories and then "Cancel"
- **THEN** the focus is on the "Rename" button of the second trajectory's row

#### Scenario: Refused rename keeps the field open
- **WHEN** a signed-in user saves a name that the API refuses with a message
- **THEN** that message is shown and the name field stays open

#### Scenario: Delete asks for confirmation
- **WHEN** a signed-in user presses "Delete" on the trajectory "English → Hungarian"
- **THEN** "Delete trajectory English → Hungarian? Its words, translations and practice go with it." is shown below that row with "Yes, delete" and "Cancel", no browser dialog is opened, and no delete request is sent yet

#### Scenario: Confirmed delete removes the trajectory from the list
- **WHEN** a signed-in user presses "Delete" and then "Yes, delete", and the API answers 204
- **THEN** the trajectory disappears from the list without a page reload

#### Scenario: Declined delete keeps the trajectory
- **WHEN** a signed-in user presses "Delete" and then "Cancel"
- **THEN** no delete request is sent, the confirmation closes and the trajectory stays in the list

#### Scenario: Failed delete shows the message and keeps the trajectory
- **WHEN** a signed-in user presses "Delete" and then "Yes, delete", and the API answers an error with a message
- **THEN** that message is shown as the API sent it, and the trajectory stays in the list

### Requirement: Web app shows a trajectory's page
A trajectory's name in the list SHALL link to its Practice page. Practice, Words and Upload SHALL each show a link "All trajectories", the name, the languages by English name unless the name already is those, and "<n> books, <n> words, <n> lookups". Without words, Practice and Words SHALL show "No words yet. Upload a Kindle vocab.db first." and "Upload words". An unknown or another user's trajectory SHALL show "Trajectory not found" and "All trajectories", without tabs.

#### Scenario: Trajectory name links to its page
- **WHEN** a signed-in user's trajectory list is shown
- **THEN** each trajectory's name is a link to `/trajectories/<id>` for its id, and following it shows that trajectory's Practice page

#### Scenario: Page shows name, languages and totals
- **WHEN** a signed-in user opens Practice, Words and Upload of an `en` → `hu` trajectory named "Evening reading" holding `app/fixtures/vocab.db`
- **THEN** each page shows "Evening reading", "English" and "Hungarian", "4 books, 640 words, 733 lookups", and a link "All trajectories", and none shows "<<<"

#### Scenario: Languages are left out when the name already is those
- **WHEN** a signed-in user opens Practice, Words and Upload of an `en` → `hu` trajectory named "English → Hungarian"
- **THEN** each page's heading shows "English → Hungarian" once, with the totals

#### Scenario: Back link returns to the list
- **WHEN** a signed-in user on a trajectory's Practice, Words or Upload page follows the link "All trajectories"
- **THEN** the trajectory list is shown

#### Scenario: Page without words shows the empty message
- **WHEN** a signed-in user opens the Practice page, and then the Words page, of a trajectory with no stored words
- **THEN** each shows "No words yet. Upload a Kindle vocab.db first." and "Upload words", and no word table is shown

#### Scenario: Upload words opens the Upload page
- **WHEN** a signed-in user follows "Upload words" on the Practice or the Words page of a trajectory with no stored words
- **THEN** that trajectory's Upload page is shown

#### Scenario: Unknown trajectory page shows not found
- **WHEN** a signed-in user opens `/trajectories/<id>`, `/trajectories/<id>/words` or `/trajectories/<id>/upload` for another user's trajectory or an id that does not exist
- **THEN** "Trajectory not found" and a link "All trajectories" to the list are shown, with no tabs, no totals, no practice sets, no table and no upload

#### Scenario: Trajectory page fits a phone
- **WHEN** Practice, Words with the table and an opened word's sentences, and Upload of a trajectory with a 60-character name without spaces are rendered at 390 × 844 with touch input
- **THEN** no element is wider than the screen, every control can be tapped, and the name and long book titles wrap

### Requirement: Web app shows a run's progress and result
While the latest run is unfinished, Words SHALL show "Translating: <done> of <total>, <failed> failed", where done counts translated and failed words. It SHALL refresh this without a reload, with at most one run request every 3 seconds, and disable the three actions. After the run, it SHALL show "<n> translated, <m> failed", also after a reload, and refresh the counts. Browsing, uploading and translating one word SHALL keep working, and leaving Words SHALL NOT stop it.

#### Scenario: Progress is shown while a run runs
- **WHEN** a signed-in user opens a trajectory's Words page and the latest run is unfinished with 640 words, 118 translated and 2 failed
- **THEN** "Translating: 120 of 640, 2 failed" is shown

#### Scenario: Progress updates without a reload
- **WHEN** a run is shown in progress and the API then answers 200 translated and 2 failed for it
- **THEN** "Translating: 202 of 640, 2 failed" is shown without a page reload

#### Scenario: Progress is requested at most every three seconds
- **WHEN** a run is shown in progress for 9 seconds
- **THEN** no two run requests were sent less than 3 seconds apart

#### Scenario: Progress is right after coming back to Words
- **WHEN** a signed-in user starts a run of 640 words on Words, opens Practice, and returns to Words when the API answers 200 translated and 2 failed for that run
- **THEN** "Translating: 202 of 640, 2 failed" is shown and goes on being refreshed, the three actions are disabled, and no second run was started

#### Scenario: Run that ended on another page shows its result
- **WHEN** a signed-in user leaves Words during a run, the run ends with 638 translated and 2 failed, and the user returns to Words
- **THEN** "638 translated, 2 failed" is shown, the translated count and markers show the new translations, and "Translate all" is enabled

#### Scenario: Actions are disabled while a run runs
- **WHEN** the latest run is unfinished
- **THEN** "Translate missing", "Translate all" and "Translate selected" are disabled, and paging, the book filter, the sort, an opened word's "Translate" button and the upload on the Upload page still work

#### Scenario: Result is shown when the run ends
- **WHEN** a run in progress ends with 638 translated and 2 failed
- **THEN** "638 translated, 2 failed" is shown, the actions are enabled again, and the translated count and markers show the new translations without a reload

#### Scenario: Result is shown after a reload
- **WHEN** a signed-in user reloads the Words page of a trajectory whose latest run ended with 638 translated and 2 failed
- **THEN** "638 translated, 2 failed" is shown

#### Scenario: Refused start shows the API's message
- **WHEN** a signed-in user confirms a run and the API answers 409 or 400 with a message
- **THEN** that message is shown as the API sent it

#### Scenario: Run controls fit a phone
- **WHEN** a Words page with the three actions, the table's checkboxes, an open confirmation, a run's progress and an opened word with "Translate again" is rendered at 390 × 844 with touch input
- **THEN** no element is wider than the screen, and every button and checkbox can be tapped
