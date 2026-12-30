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

### Requirement: GET /trajectories/{id} returns a trajectory with its totals
`GET /trajectories/{id}` SHALL return the caller's trajectory with its id, name and languages; its numbers of stored books, words and lookups; and its stored books ordered by title, each with its id, title and number of stored words. The response SHALL validate against a contract in `app/contracts`. Another user's trajectory or an unknown id SHALL get 404 with the message "Trajectory not found".

#### Scenario: Trajectory details hold its totals
- **WHEN** `app/fixtures/vocab.db` was uploaded into the caller's `en` → `hu` trajectory and the caller calls `GET /trajectories/{id}` for it
- **THEN** the response is 200 with 4 books, 640 words and 733 lookups, and it validates against the contract

#### Scenario: Trajectory details list books with their word counts
- **WHEN** `app/fixtures/vocab.db` was uploaded into the caller's `en` → `hu` trajectory and the caller calls `GET /trajectories/{id}` for it
- **THEN** the response lists 4 books ordered by title, and the book "Project Hail Mary" has 271 words

#### Scenario: Empty trajectory details hold zero totals
- **WHEN** the caller calls `GET /trajectories/{id}` for a trajectory with no upload
- **THEN** the response is 200 with 0 books, 0 words, 0 lookups and an empty book list

#### Scenario: Another user's trajectory details get 404
- **WHEN** a caller calls `GET /trajectories/{id}` for a trajectory that belongs to another user
- **THEN** the response is 404 with the message "Trajectory not found"

#### Scenario: Unknown trajectory details get 404
- **WHEN** a caller calls `GET /trajectories/{id}` with an id that does not exist
- **THEN** the response is 404 with the message "Trajectory not found"

#### Scenario: Browse routes require the authorizer
- **WHEN** the app stack is synthesised
- **THEN** `GET /trajectories/{id}`, `GET /trajectories/{id}/words` and `GET /trajectories/{id}/words/{wordId}/lookups` exist and each uses the JWT authorizer

### Requirement: GET /trajectories/{id}/words returns one page of words
`GET /trajectories/{id}/words` SHALL return one page (25 words, page 1 by default) of the caller's trajectory's words and the total of matching words, validating against a contract. Each word has its Kindle id, word, stem, lookup count, last lookup time, last lookup's book title and number of other books it was looked up in. Another user's trajectory or an unknown id SHALL get 404.

#### Scenario: First page of words in default order
- **WHEN** `app/fixtures/vocab.db` was uploaded into the caller's `en` → `hu` trajectory and the caller calls `GET /trajectories/{id}/words` with no options
- **THEN** the response holds 25 words and a total of 640, its first words are "untenable" with 1 lookup, "indebted" with 3 and "accrue" with 1, and it validates against the contract

#### Scenario: Last page holds the remaining words
- **WHEN** the caller requests page 26 of the words of a trajectory holding `app/fixtures/vocab.db`
- **THEN** the response holds 15 words and a total of 640

#### Scenario: Page past the end is refused
- **WHEN** the caller requests page 27 of the words of a trajectory holding `app/fixtures/vocab.db`
- **THEN** the response is 400 with a message

#### Scenario: First page of a trajectory without words is empty
- **WHEN** the caller requests page 1 of the words of a trajectory with no stored words
- **THEN** the response is 200 with no words and a total of 0

#### Scenario: Large trajectory is paged
- **WHEN** a test-created file with 2,500 words and 3,000 lookups in an English book was uploaded into an `en` → `hu` trajectory and the caller requests page 1 and page 100 of its words
- **THEN** each response holds 25 words and a total of 2,500

#### Scenario: Word in several books counts its other books
- **WHEN** a word was looked up in two books of the caller's trajectory, last in "Book B"
- **THEN** its entry has "Book B" as the book of its last lookup and 1 other book

#### Scenario: Another user's words get 404
- **WHEN** a caller calls `GET /trajectories/{id}/words` for a trajectory that belongs to another user, or an id that does not exist
- **THEN** the response is 404 with the message "Trajectory not found"

### Requirement: Words are sorted in a fixed order
The words SHALL be sorted by last lookup, newest first (the default); by number of lookups, most first, then by last lookup, newest first; or by word, A to Z, ignoring case. Remaining ties SHALL be broken by Kindle word id, so the same data always gives the same order. An unknown sort, a page that is not a whole number of at least 1, or a page past the last page SHALL get 400 with a message. Page 1 SHALL always be valid, even with no matching words.

#### Scenario: Most lookups order
- **WHEN** the caller requests the words of a trajectory holding `app/fixtures/vocab.db` sorted by most lookups
- **THEN** the first words are "propulsion" with 6 lookups, "carapace" with 4 and "indebted" with 3

#### Scenario: A to Z order
- **WHEN** the caller requests the words of a trajectory holding `app/fixtures/vocab.db` sorted A to Z
- **THEN** the first words are "abhors", "accrue" and "adhesive"

#### Scenario: Equal lookup counts are ordered by newest last lookup
- **WHEN** two words have the same number of lookups and the caller requests the words sorted by most lookups
- **THEN** the word with the newer last lookup comes first

#### Scenario: Same data gives the same order
- **WHEN** the caller requests every page of a trajectory's words twice with the same sort and book
- **THEN** both runs return the same words in the same order, and every stored word appears exactly once

#### Scenario: Invalid sort or page is refused
- **WHEN** the caller requests a trajectory's words with an unknown sort, or with page 0
- **THEN** the response is 400 with a message

### Requirement: Words are filtered by book
When a book id is given, the words SHALL be only those looked up in that book. Their lookup counts, last lookup times and last lookup books, and the total, SHALL count only that book's lookups, and the number of other books SHALL be 0. A book id the trajectory does not hold SHALL give no words and a total of 0.

#### Scenario: Book filter returns that book's words
- **WHEN** the caller requests the words of a trajectory holding `app/fixtures/vocab.db` filtered to the book "Project Hail Mary"
- **THEN** the total is 271, and the first words are "tissue", "thrum" and "maladies"

#### Scenario: Book filter counts that book's lookups only
- **WHEN** a word was looked up twice in "Book A" and once, later, in "Book B", and the caller requests the words filtered to "Book A"
- **THEN** the word has 2 lookups, its last lookup is its last one in "Book A", its book is "Book A" and it has 0 other books

#### Scenario: Unknown book filter gives no words
- **WHEN** the caller requests a trajectory's words filtered to a book id the trajectory does not hold
- **THEN** the response holds no words and a total of 0

### Requirement: GET /trajectories/{id}/words/{wordId}/lookups returns a word's lookups
The route SHALL return every stored lookup of the word in the caller's trajectory, newest first, each with its usage sentence or none, its book title and its time, validating against a contract. With a book id given, only that book's lookups SHALL be returned. The word id SHALL be URL-encoded in the path. An unknown word, another user's trajectory or an unknown trajectory SHALL get 404.

#### Scenario: Word's lookups are returned newest first
- **WHEN** the caller requests the lookups of "propulsion" in a trajectory holding `app/fixtures/vocab.db`
- **THEN** the response holds 6 lookups, each with its book title and time, ordered newest first, and it validates against the contract

#### Scenario: Encoded word id with a colon and accented letter
- **WHEN** a trajectory holds the word id `de:Bär` and the caller requests its lookups with the id URL-encoded in the path
- **THEN** the response is 200 with that word's lookups

#### Scenario: Lookups filtered to a book
- **WHEN** a word was looked up in two books and the caller requests its lookups filtered to one of them
- **THEN** only that book's lookups are returned

#### Scenario: Lookup without a sentence has none
- **WHEN** a stored lookup has no usage sentence and the caller requests its word's lookups
- **THEN** that lookup is returned with no sentence

#### Scenario: Unknown word or trajectory lookups get 404
- **WHEN** the caller requests the lookups of a word id the trajectory does not hold, or of a word in another user's trajectory or an unknown trajectory
- **THEN** the response is 404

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

### Requirement: Web app shows the words in a paged table
The page SHALL show one row per word, 25 per page: the word, followed by its stem in parentheses when they differ ignoring case; the number of lookups; the date of the last lookup as YYYY-MM-DD in the browser's time zone; and that lookup's book, followed by "+<n> more" when the word was looked up in n other books. "Previous", "Next" and "Page <p> of <total>" SHALL move between pages.

#### Scenario: Default table matches the fixture
- **WHEN** a signed-in user opens the page of a trajectory holding `app/fixtures/vocab.db`
- **THEN** the table shows 25 rows, "Page 1 of 26", and its first rows are "untenable" with 1 lookup, "indebted" with 3 and "accrue" with 1

#### Scenario: Different stem is shown in parentheses
- **WHEN** the table shows the word "abhors" with the stem "abhor"
- **THEN** the row shows "abhors (abhor)"

#### Scenario: Stem differing only in case is not shown
- **WHEN** the table shows the word "Rocky" with the stem "rocky"
- **THEN** the row shows "Rocky" with no stem in parentheses

#### Scenario: Last lookup date is shown as YYYY-MM-DD
- **WHEN** the table shows a word whose last lookup was on 3 March 2021
- **THEN** the row shows the date "2021-03-03"

#### Scenario: Last lookup date uses the browser's time zone
- **WHEN** the browser's time zone is Europe/Budapest and the table shows a word whose last lookup was at 2021-03-02T23:30:00Z
- **THEN** the row shows the date "2021-03-03"

#### Scenario: Word from other books shows more
- **WHEN** the table shows a word last looked up in "Book B" and also looked up in one other book
- **THEN** the row shows "Book B" followed by "+1 more"

#### Scenario: Next and Previous move between pages
- **WHEN** a signed-in user presses "Next" on page 1 of 26 and then "Previous"
- **THEN** "Page 2 of 26" with the second 25 words is shown, then "Page 1 of 26" again

#### Scenario: Previous and Next are disabled at the ends
- **WHEN** the table shows page 1, or the last page
- **THEN** "Previous" is disabled on page 1, and "Next" is disabled on the last page

### Requirement: Web app filters and sorts the table, kept in the address
The page SHALL offer a book filter of "All books" and each book, each showing its number of words, and a sort of "Last looked up" (default), "Most lookups" and "A to Z". Changing either SHALL go to page 1. The book, sort and page SHALL be kept in the address, with ids encoded, so a reload and the browser's Back button restore them. When the API answers 400 for the table, the page SHALL show the API's message instead of the table.

#### Scenario: API refusal of the table shows its message
- **WHEN** a signed-in user opens a trajectory's page with an address asking for a page past the last page or an unknown sort, and the API answers 400 with a message
- **THEN** that message is shown as the API sent it, and no word table is shown

#### Scenario: Filter choices show their word counts
- **WHEN** a signed-in user opens the book filter of a trajectory holding `app/fixtures/vocab.db`
- **THEN** "All books" shows 640 words and "Project Hail Mary" shows 271 words

#### Scenario: Choosing a book shows its words
- **WHEN** a signed-in user chooses "Project Hail Mary" in the book filter
- **THEN** the table shows "Page 1 of 11" and its first rows are "tissue", "thrum" and "maladies"

#### Scenario: Choosing a sort reorders the table
- **WHEN** a signed-in user chooses "Most lookups"
- **THEN** the first rows are "propulsion" with 6 lookups, "carapace" with 4 and "indebted" with 3

#### Scenario: Changing filter or sort returns to page 1
- **WHEN** a signed-in user on page 3 changes the book filter or the sort
- **THEN** the table shows page 1

#### Scenario: Reload keeps book, sort and page
- **WHEN** a signed-in user has chosen a book, a sort and page 2, and reloads the page
- **THEN** the same book, sort and page are shown

#### Scenario: Back restores the previous table state
- **WHEN** a signed-in user moves from page 1 to page 2 and presses the browser's Back button
- **THEN** page 1 is shown with the same book and sort

### Requirement: Web app shows a word's sentences
Opening a row SHALL show every lookup of the word, newest first, each with its sentence, book title, and date and time as "YYYY-MM-DD HH:MM:SS" in the browser's time zone, since one word can be looked up several times a day. With a book chosen, only that book's lookups SHALL be shown. A lookup without a sentence SHALL show "No sentence stored".

#### Scenario: Opening propulsion shows six sentences
- **WHEN** a signed-in user opens the row "propulsion" in a trajectory holding `app/fixtures/vocab.db` with "All books" chosen
- **THEN** six sentences are shown, newest first, each with its book and its date and time in the form "YYYY-MM-DD HH:MM:SS"

#### Scenario: Sentence time uses the browser's time zone
- **WHEN** the browser's time zone is Europe/Budapest and a signed-in user opens a word with a lookup at 2021-03-02T23:30:05Z
- **THEN** that lookup shows "2021-03-03 00:30:05"

#### Scenario: Sentences follow the chosen book
- **WHEN** a book is chosen and a signed-in user opens a word that was also looked up in other books
- **THEN** only the sentences from the chosen book are shown

#### Scenario: Lookup without a sentence says so
- **WHEN** a signed-in user opens a word with a lookup that has no stored sentence
- **THEN** "No sentence stored" is shown for that lookup

### Requirement: Web app translates an opened word on request
An opened word SHALL show its stored translation, or a "Translate" button when it has none. Pressing it SHALL request a translation once. While it runs, the button SHALL show "Translating…" and be disabled. The result SHALL replace the button without a page reload. A failure SHALL show "Translation failed. Try again." and keep the button.

#### Scenario: Word without a translation shows Translate
- **WHEN** a signed-in user opens a word that has no translation
- **THEN** a "Translate" button is shown and no translation request is sent

#### Scenario: Translation in progress disables the button
- **WHEN** a signed-in user presses "Translate" and the API has not answered yet
- **THEN** the button shows "Translating…" and is disabled, and pressing it again sends no further request

#### Scenario: Finished translation replaces the button
- **WHEN** a signed-in user presses "Translate" and the API answers a translation
- **THEN** the translation is shown in place of the button, without a page reload

#### Scenario: Stored translation is shown on reopening
- **WHEN** a signed-in user reloads the page or opens again a word that has a translation
- **THEN** the translation is shown with no "Translate" button and no translation request is sent

#### Scenario: Failed translation keeps the button
- **WHEN** a signed-in user presses "Translate" and the API answers an error or does not answer
- **THEN** "Translation failed. Try again." is shown and the "Translate" button can be pressed again

### Requirement: Web app shows a translation with its meanings and sentences
A translation SHALL show "<word> → <lemma>" when the lemma differs from the word ignoring case, then the meanings numbered from 1 in the stored order, each with its part of speech, its translations and its hint when it has one. Each sentence linked to a meaning SHALL show that number, such as "2.", and the word's translation there. Other sentences show no meaning. The page SHALL fit a 390 × 844 touch screen.

#### Scenario: Different lemma is shown with an arrow
- **WHEN** a signed-in user views the translation of "abhors" with the lemma "abhor"
- **THEN** "abhors → abhor" is shown

#### Scenario: Lemma differing only in case is not shown
- **WHEN** a signed-in user views the translation of "Colon" with the lemma "colon"
- **THEN** no arrow and no separate lemma are shown

#### Scenario: Same lemma is not repeated
- **WHEN** a signed-in user views the translation of "propulsion" with the lemma "propulsion"
- **THEN** no arrow and no separate lemma are shown

#### Scenario: Meanings are numbered in stored order
- **WHEN** a signed-in user views a translation with two meanings
- **THEN** they are shown as "1." and "2." in the stored order, each with its part of speech, its translations and its hint when it has one

#### Scenario: Sentence shows its meaning and word translation
- **WHEN** a signed-in user views a translation in which a sentence uses meaning 2 with a word translation
- **THEN** that sentence shows "2." and that word translation, and no translation of the whole sentence

#### Scenario: Later sentence shows no meaning
- **WHEN** a signed-in user views a translated word that has a lookup added by a later upload
- **THEN** that lookup's sentence shows no meaning number and no word translation

#### Scenario: Translation fits a phone
- **WHEN** an opened word with the "Translate" button, and one with a five-meaning translation, are rendered at 390 × 844 with touch input
- **THEN** no element is wider than the screen and the "Translate" button can be tapped

### Requirement: Words show whether they are translated
`GET /trajectories/{id}/words` SHALL also return the number of matching words, for the same book filter, that have a translation, and for each word whether it has one, validating against its contract. The trajectory page SHALL show "<n> of <total> words translated" for the chosen book, and mark each translated word in the table with text a screen reader can read.

#### Scenario: Words response counts translated words
- **WHEN** a test-created `vocab.db` with 4 words was uploaded into the caller's `en` → `hu` trajectory, one word is translated, and the caller requests its words
- **THEN** the response holds a total of 4 and 1 translated, only that word is flagged as translated, and the response validates against the contract

#### Scenario: Translated count follows the book filter
- **WHEN** the caller's trajectory holds `app/fixtures/vocab.db`, one word looked up only in another book is translated, and the caller requests the words filtered to "Project Hail Mary"
- **THEN** the response holds a total of 271 and 0 translated

#### Scenario: Page shows how many words are translated
- **WHEN** a signed-in user opens the page of a trajectory holding `app/fixtures/vocab.db` in which 412 words are translated
- **THEN** "412 of 640 words translated" is shown

#### Scenario: Translated word is marked for screen readers
- **WHEN** the table shows one translated and one untranslated word
- **THEN** the translated word's row has a mark whose accessible text says it is translated, and the other row has none

### Requirement: Web app starts a translation run
The trajectory page SHALL offer "Translate missing", "Translate all" and "Translate selected", the last for the words ticked in the table, all following the book filter. Ticks SHALL survive paging and sorting, and changing the book SHALL clear them. Each action SHALL first show a confirmation in the page with the number of words to translate and of translations to be replaced, and start the run only when confirmed. An action with no words SHALL be disabled.

#### Scenario: Translate missing confirms the untranslated words
- **WHEN** a signed-in user presses "Translate missing" in a 4-word trajectory in which one word is translated
- **THEN** the page shows "Words to translate: 3. Translations to replace: 0." with "Start" and "Cancel", and no run request is sent yet

#### Scenario: Translate all confirms the replacements
- **WHEN** a signed-in user presses "Translate all" in a 4-word trajectory in which all 4 words are translated
- **THEN** the page shows "Words to translate: 4. Translations to replace: 4."

#### Scenario: Translate missing on the full fixture confirms 640 words
- **WHEN** a signed-in user presses "Translate missing" on the page of a trajectory holding `app/fixtures/vocab.db` with nothing translated
- **THEN** the page shows "Words to translate: 640. Translations to replace: 0."

#### Scenario: Confirmed action starts the run
- **WHEN** a signed-in user presses "Translate missing" and then "Start"
- **THEN** one run request for the missing words, with the chosen book, is sent

#### Scenario: Cancelled confirmation starts no run
- **WHEN** a signed-in user presses "Translate all" and then "Cancel"
- **THEN** no run request is sent, the confirmation closes, and no browser dialog was opened

#### Scenario: Actions follow the book filter
- **WHEN** a signed-in user has chosen "Project Hail Mary" in a trajectory holding `app/fixtures/vocab.db` with nothing translated, and presses "Translate all"
- **THEN** the page shows "Words to translate: 271. Translations to replace: 0."

#### Scenario: Translate selected confirms the ticked words
- **WHEN** a signed-in user ticks three words, one of them translated, and presses "Translate selected"
- **THEN** the page shows "Words to translate: 3. Translations to replace: 1.", and after "Start" the run request names exactly those three words

#### Scenario: Selection survives paging and sorting
- **WHEN** a signed-in user ticks a word on page 1, moves to page 2, ticks another word, changes the sort, and returns to that word's page
- **THEN** both words are still ticked and "Translate selected" confirms 2 words

#### Scenario: Changing the book clears the selection
- **WHEN** a signed-in user ticks two words and then chooses another book
- **THEN** no word is ticked and "Translate selected" is disabled

#### Scenario: Actions without words are disabled
- **WHEN** a trajectory's words for the chosen book are all translated and no word is ticked
- **THEN** "Translate missing" and "Translate selected" are disabled, and "Translate all" is enabled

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

### Requirement: Web app translates an opened word again
An opened word with a translation SHALL show a "Translate again" button that requests a new translation once, showing "Translating…" and disabled while it runs, as "Translate" does. The old translation SHALL stay shown until the new one replaces it without a page reload. A failure SHALL show "Translation failed. Try again." and keep the old translation and the button.

#### Scenario: Translated word shows Translate again
- **WHEN** a signed-in user opens a word that has a translation
- **THEN** its translation and a "Translate again" button are shown, and no translation request is sent

#### Scenario: Old translation stays shown while translating again
- **WHEN** a signed-in user presses "Translate again" and the API has not answered yet
- **THEN** the old translation is still shown, the button shows "Translating…" and is disabled, and pressing it again sends no further request

#### Scenario: New translation replaces the shown one
- **WHEN** a signed-in user presses "Translate again" and the API answers a new translation
- **THEN** the new translation is shown in place of the old one, without a page reload

#### Scenario: Failed Translate again keeps the shown translation
- **WHEN** a signed-in user presses "Translate again" and the API answers an error or does not answer
- **THEN** "Translation failed. Try again." is shown, the old translation is still shown, and "Translate again" can be pressed again
