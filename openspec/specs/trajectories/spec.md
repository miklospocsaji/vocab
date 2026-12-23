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
Each trajectory name in the list SHALL link to `/trajectories/<id>`. That page SHALL show a link "<<<" back to the list, the name, both languages by English name and the totals as "<n> books, <n> words, <n> lookups". With no stored words it SHALL show "No words yet. Upload a Kindle vocab.db first." For another user's or an unknown trajectory it SHALL show "Trajectory not found" and no upload.

#### Scenario: Trajectory name links to its page
- **WHEN** a signed-in user's trajectory list is shown
- **THEN** each trajectory's name is a link to `/trajectories/<id>` for its id, and following it shows that trajectory's page

#### Scenario: Page shows name, languages and totals
- **WHEN** a signed-in user opens the page of an `en` → `hu` trajectory holding `app/fixtures/vocab.db`
- **THEN** the page shows its name, "English" and "Hungarian", "4 books, 640 words, 733 lookups", and a link "<<<" back to the list

#### Scenario: Back link returns to the list
- **WHEN** a signed-in user on a trajectory's page follows the link "<<<"
- **THEN** the trajectory list is shown

#### Scenario: Page without words shows the empty message
- **WHEN** a signed-in user opens the page of a trajectory with no stored words
- **THEN** "No words yet. Upload a Kindle vocab.db first." is shown and no word table is shown

#### Scenario: Unknown trajectory page shows not found
- **WHEN** a signed-in user opens `/trajectories/<id>` for another user's trajectory or an id that does not exist
- **THEN** "Trajectory not found" is shown, with no totals, no table and no upload

#### Scenario: Trajectory page fits a phone
- **WHEN** a trajectory page with totals, the upload, the table and an opened word's sentences is rendered at 390 × 844 with touch input
- **THEN** no element is wider than the screen, every control can be tapped, and long book titles wrap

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
