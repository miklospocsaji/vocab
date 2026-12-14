# trajectories Specification

## Purpose
Learning trajectories: each pairs a foreign language (the language of the books) with the learner's own language. A signed-in user creates, lists, renames and deletes their own trajectories, in the API and the web app. Later features file words and filter practice by trajectory.

## Requirements

### Requirement: Trajectories are stored per user in their own table
A new migration SHALL create `app.trajectories`. It is keyed by its own id, references `app.users`, and holds a name, a foreign language, an own language and a creation time. The database SHALL reject two equal languages, a second trajectory of the same user with the same language pair, and a second name of the same user that differs only in case. Earlier migration files SHALL NOT change.

#### Scenario: Trajectories table comes from a new migration
- **WHEN** all migrations are applied to an empty database
- **THEN** `app.trajectories` exists with a reference to `app.users`, and no earlier migration file has changed

#### Scenario: Database rejects equal languages
- **WHEN** a row whose foreign language equals its own language is inserted directly into `app.trajectories`
- **THEN** the database rejects the insert

#### Scenario: Database rejects a duplicate pair for the same user
- **WHEN** a second row with the same user, foreign language and own language as an existing row is inserted directly
- **THEN** the database rejects the insert

#### Scenario: Database rejects a case-insensitive duplicate name for the same user
- **WHEN** a second row for the same user is inserted directly with a name that differs from an existing one only in case
- **THEN** the database rejects the insert

#### Scenario: Different users may hold the same pair and name
- **WHEN** two different users each have a trajectory with the same languages and the same name
- **THEN** both rows are stored

### Requirement: Languages come from a fixed list
The contracts SHALL define the supported languages as the ISO 639-1 codes `en`, `de`, `fr`, `es`, `it`, `pt`, `nl` and `hu`, each with its English name. Any other code SHALL be refused as invalid input, and so SHALL a trajectory whose foreign and own languages are the same.

#### Scenario: Language list holds the eight codes with English names
- **WHEN** the language list is read from the contracts package entry point
- **THEN** it holds exactly `en`, `de`, `fr`, `es`, `it`, `pt`, `nl` and `hu`, with `en` named "English" and `hu` named "Hungarian"

#### Scenario: Unknown language code is refused
- **WHEN** `POST /trajectories` is called with a foreign language `xx`
- **THEN** the response is 400 with a message, and no trajectory is created

#### Scenario: Equal languages are refused
- **WHEN** `POST /trajectories` is called with `en` as both the foreign and the own language
- **THEN** the response is 400 with a message, and no trajectory is created

### Requirement: GET /trajectories lists the caller's trajectories
`GET /trajectories` SHALL return only the caller's own trajectories, oldest first. Each trajectory has its id, name, foreign language, own language and creation time, and the response SHALL validate against its contract. On first use the caller's user row SHALL be created, as `GET /me` creates it.

#### Scenario: Trajectories are listed oldest first
- **WHEN** a caller who created trajectories A and then B calls `GET /trajectories`
- **THEN** the response lists A before B, validates against the contract, and holds no other user's trajectories

#### Scenario: New caller gets an empty list
- **WHEN** a caller whose `sub` has no row in `app.users` calls `GET /trajectories`
- **THEN** the response is an empty list and a user row for that `sub` exists

### Requirement: POST /trajectories creates a trajectory
`POST /trajectories` with a foreign language, an own language and an optional name SHALL create a trajectory for the caller and answer 201 with it. A name is stored trimmed. With no name, the name SHALL be "<foreign English name> → <own English name>". A duplicate language pair or a duplicate name SHALL get 409 with a message.

#### Scenario: Create answers 201 with the trajectory
- **WHEN** a caller posts foreign language `de`, own language `hu` and the name "German reading"
- **THEN** the response is 201 with a trajectory named "German reading" with languages `de` and `hu`, which validates against the contract

#### Scenario: Missing name defaults to the language pair
- **WHEN** a caller posts foreign language `en` and own language `hu` without a name
- **THEN** the created trajectory is named "English → Hungarian"

#### Scenario: Duplicate language pair is refused with 409
- **WHEN** a caller who already has an `en` → `hu` trajectory posts `en` and `hu` again
- **THEN** the response is 409 with a message, and the caller still has one `en` → `hu` trajectory

#### Scenario: Duplicate name on create is refused with 409
- **WHEN** a caller who has a trajectory named "Books" posts a new pair with the name "books"
- **THEN** the response is 409 with a message, and no trajectory is created

### Requirement: Trajectory names are validated
A name SHALL be 1 to 60 characters once trimmed, on create and on rename. A name that is empty or blank once trimmed, or longer than 60 characters once trimmed, SHALL get 400 with a message.

#### Scenario: Blank name is refused
- **WHEN** a caller creates or renames a trajectory with the name "   "
- **THEN** the response is 400 with a message, and nothing is created or changed

#### Scenario: Name over 60 characters is refused
- **WHEN** a caller creates or renames a trajectory with a 61-character name
- **THEN** the response is 400 with a message, and nothing is created or changed

#### Scenario: Surrounding spaces are trimmed
- **WHEN** a caller creates a trajectory with the name "  Novels  "
- **THEN** the created trajectory is named "Novels"

### Requirement: PATCH /trajectories/{id} renames a trajectory
`PATCH /trajectories/{id}` with a name SHALL rename the caller's trajectory and return it. Its languages SHALL never change: a request that includes a foreign or own language SHALL get 400 with a message. A name already used by another of the caller's trajectories, ignoring case, SHALL get 409 with a message.

#### Scenario: Rename changes only the name
- **WHEN** a caller renames their `en` → `hu` trajectory to "Thrillers"
- **THEN** the response holds the trajectory named "Thrillers" with languages still `en` and `hu`, and a later `GET /trajectories` shows the new name

#### Scenario: Rename with languages in the request is refused with 400
- **WHEN** a caller sends `PATCH /trajectories/{id}` with a name and a foreign or own language
- **THEN** the response is 400 with a message, and the trajectory's name and languages are unchanged

#### Scenario: Duplicate name on rename is refused with 409
- **WHEN** a caller renames a trajectory to a name another of their trajectories has, in different case
- **THEN** the response is 409 with a message, and the name is unchanged

### Requirement: DELETE /trajectories/{id} deletes a trajectory
`DELETE /trajectories/{id}` SHALL delete the caller's trajectory and answer 204 with no body. It SHALL also delete the books, words and lookups stored in that trajectory, and SHALL NOT change those of any other trajectory.

#### Scenario: Delete answers 204 and removes the trajectory
- **WHEN** a caller deletes one of their trajectories
- **THEN** the response is 204, and a later `GET /trajectories` no longer lists it

#### Scenario: Delete removes the trajectory's uploaded data
- **WHEN** `app/fixtures/vocab.db` was uploaded into two English trajectories and the caller deletes the first one
- **THEN** no book, word or lookup of the first trajectory remains stored, and the second trajectory still holds its 4 books, 640 words and 733 lookups

### Requirement: Other users' trajectories are not found
Rename and delete SHALL act only on the caller's own trajectories. A trajectory of another user, or an id that does not exist, SHALL get 404 and never 403, so its existence is not revealed. The trajectory SHALL be left unchanged.

#### Scenario: Another user's trajectory gets 404
- **WHEN** a caller renames or deletes a trajectory that belongs to another user
- **THEN** the response is 404, and that trajectory is unchanged

#### Scenario: Unknown trajectory id gets 404
- **WHEN** a caller renames or deletes a trajectory id that does not exist
- **THEN** the response is 404

#### Scenario: Trajectory routes require the authorizer
- **WHEN** the app stack is synthesised
- **THEN** `GET /trajectories`, `POST /trajectories`, `PATCH /trajectories/{id}` and `DELETE /trajectories/{id}` exist and each uses the JWT authorizer

### Requirement: Web app lists and creates trajectories
A signed-in user SHALL see a "Trajectories" heading on the home page, listing each trajectory's name and its two languages by English name, or "No trajectories yet" when there are none. A form with "Foreign language" and "Your language" selects ("Your language" defaults to Hungarian), an optional "Name" field and a "Create" button SHALL create a trajectory, which then appears in the list without a reload.

#### Scenario: Signed-in user sees their trajectories
- **WHEN** a signed-in user's home page loads and `GET /trajectories` returns two trajectories
- **THEN** a "Trajectories" heading is shown, with each trajectory's name and its two languages by English name

#### Scenario: Empty list shows a message
- **WHEN** a signed-in user's home page loads and `GET /trajectories` returns an empty list
- **THEN** "No trajectories yet" is shown

#### Scenario: Own language defaults to Hungarian
- **WHEN** a signed-in user's home page shows the create form
- **THEN** the "Your language" select has Hungarian selected

#### Scenario: Created trajectory appears without a reload
- **WHEN** a signed-in user chooses a foreign language and presses "Create", and the API answers 201
- **THEN** the new trajectory appears in the list without a page reload

#### Scenario: Refused create shows the API's message
- **WHEN** a signed-in user presses "Create" and the API answers 409 or 400 with a message
- **THEN** that message is shown as the API sent it

#### Scenario: Signed-out visitor sees no trajectories
- **WHEN** the web app loads with no session
- **THEN** no "Trajectories" heading, list or create form is shown, and `GET /trajectories` is not called

#### Scenario: Trajectory screen fits a phone
- **WHEN** a signed-in user's home page, with trajectories and the form, is rendered at 390 × 844 with touch input
- **THEN** no element is wider than the screen, and every select, field and button can be tapped

### Requirement: Web app renames and deletes trajectories
Each listed trajectory SHALL have a "Rename" button and a "Delete" button. "Rename" turns the name into a field with "Save" and "Cancel". If the API refuses a name, its message is shown and the field stays open. "Delete" SHALL ask for confirmation with "Delete trajectory <name>?" and SHALL call the API only after the user confirms.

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
- **THEN** a confirmation "Delete trajectory English → Hungarian?" is asked before any delete request is sent

#### Scenario: Confirmed delete removes the trajectory from the list
- **WHEN** a signed-in user confirms the deletion and the API answers 204
- **THEN** the trajectory disappears from the list without a page reload

#### Scenario: Declined delete keeps the trajectory
- **WHEN** a signed-in user declines the confirmation
- **THEN** no delete request is sent and the trajectory stays in the list
