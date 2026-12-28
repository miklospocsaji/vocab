## MODIFIED Requirements

### Requirement: Web app lists and creates trajectories
A signed-in user SHALL see a "Trajectories" heading on the home page and a row per trajectory with its name, its two languages by English name, and "Upload", a link to the trajectory's page. An empty list SHALL say what to do next. A "New trajectory" form, beside the list or below it on a phone, with "Foreign language" and "Your language" selects ("Your language" defaults to Hungarian), an optional "Name" field and a "Create" button SHALL create a trajectory, which then appears in the list without a reload.

#### Scenario: Signed-in user sees their trajectories
- **WHEN** a signed-in user's home page loads and `GET /trajectories` returns two trajectories
- **THEN** a "Trajectories" heading is shown, with each trajectory's name, its two languages by English name, "Upload", "Rename" and "Delete"

#### Scenario: Upload in a row opens the trajectory's page
- **WHEN** a signed-in user follows "Upload" in a trajectory's row
- **THEN** that trajectory's page is shown at `/trajectories/<id>`, with its upload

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
Each listed trajectory SHALL have a "Rename" button and a "Delete" button. "Rename" turns the name into a field with "Save" and "Cancel". If the API refuses a name, its message is shown and the field stays open. "Delete" SHALL ask below the row "Delete trajectory <name>? Its words, translations and practice go with it.", with "Yes, delete" and "Cancel", SHALL open no browser dialog, and SHALL call the API only after "Yes, delete".

#### Scenario: Rename saves the new name
- **WHEN** a signed-in user presses "Rename", enters a new name and presses "Save", and the API accepts it
- **THEN** the list shows the new name and the field is closed

#### Scenario: Cancel keeps the old name
- **WHEN** a signed-in user presses "Rename", edits the name and presses "Cancel"
- **THEN** the old name is shown and no rename request is sent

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
