## ADDED Requirements

### Requirement: Uploaded data is stored per trajectory
New migrations SHALL create tables for a trajectory's books (Kindle id, title, authors, language), words (Kindle id, word, stem, language) and lookups (Kindle id, word, book, usage sentence, time), stored exactly as in the file, one row per stored lookup. Each trajectory SHALL hold its own copy. The database SHALL reject the same book, word or lookup Kindle id twice in one trajectory. Earlier migration files SHALL NOT change.

#### Scenario: Upload tables come from new migrations
- **WHEN** all migrations are applied to an empty database
- **THEN** the tables for a trajectory's books, words and lookups exist, and no earlier migration file has changed

#### Scenario: Database rejects a duplicate lookup in a trajectory
- **WHEN** a lookup, word or book with a Kindle id already stored in a trajectory is inserted directly into that trajectory again
- **THEN** the database rejects the insert

#### Scenario: Stored fields equal the file
- **WHEN** `app/fixtures/vocab.db` is uploaded into an empty English trajectory
- **THEN** every stored book, word and lookup has the same Kindle id, title, authors, language, word, stem, usage sentence and time as the parsed file

#### Scenario: Each lookup keeps its own context
- **WHEN** a file holding three lookups of one word, with different sentences, books or times, is uploaded into a matching trajectory
- **THEN** all three lookups are stored for that word, each with its own sentence, book and time

#### Scenario: Same file is stored in two trajectories
- **WHEN** `app/fixtures/vocab.db` is uploaded into an empty `en` → `hu` trajectory and then into an empty second English trajectory
- **THEN** each answers 4 books, 640 words and 733 lookups added, and each trajectory holds its own rows

### Requirement: Only lookups from books in the foreign language are stored
A lookup SHALL be stored only when its book's language is the trajectory's foreign language, comparing only the language part of a regional code and ignoring case. Other lookups, including those whose book has no language, SHALL be skipped and counted, not treated as an error. A book or word with no stored lookup SHALL NOT be stored.

#### Scenario: Regional book language counts as its language
- **WHEN** a file whose books have the languages `en-US` and `EN-gb` is uploaded into an `en` → `hu` trajectory
- **THEN** the lookups of both books are stored and none is skipped

#### Scenario: Lookups from another language are skipped
- **WHEN** `app/fixtures/vocab.db` is uploaded into an empty `de` → `hu` trajectory
- **THEN** the response is 200 with 0 books, 0 words and 0 lookups added and 733 lookups skipped, and nothing is stored in that trajectory

#### Scenario: Book without a language is skipped
- **WHEN** a file with one book in `en` and one book with no language is uploaded into an `en` → `hu` trajectory
- **THEN** only the first book's lookups are stored, and the other book's lookups are counted as skipped

#### Scenario: Unused books and words are not stored
- **WHEN** a file with an English and a German book is uploaded into an `en` → `hu` trajectory
- **THEN** the German book is not stored, and no word is stored that only the German book's lookups reference

### Requirement: A repeated upload adds only what is new
An upload SHALL add only the books, words and lookups whose Kindle ids the trajectory does not hold yet, and SHALL NOT change or remove any stored row, even when the file is older than what is stored. The counts SHALL report only the rows added.

#### Scenario: Newer file adds only the new rows
- **WHEN** `app/fixtures/vocab-older.db` is uploaded into an empty `en` → `hu` trajectory and then `app/fixtures/vocab.db` is uploaded into it
- **THEN** the first response reports 4 books, 492 words, 550 lookups added and 0 skipped, and the second reports 0 books, 148 words, 183 lookups added and 0 skipped

#### Scenario: Same file again adds nothing
- **WHEN** `app/fixtures/vocab.db` or `app/fixtures/vocab-older.db` is uploaded into a trajectory that already holds `app/fixtures/vocab.db`
- **THEN** the response reports 0 books, 0 words, 0 lookups added and 0 skipped, and the stored rows are unchanged

#### Scenario: Older file changes nothing stored
- **WHEN** a file holding a stored book, word or lookup id with a different title, stem or sentence is uploaded into that trajectory
- **THEN** the stored row keeps its earlier values

### Requirement: An upload is stored completely or not at all
An upload SHALL be stored in one unit: when any part of storing it fails, no book, word or lookup of that upload SHALL remain stored.

#### Scenario: Failed store leaves the trajectory unchanged
- **WHEN** storing an upload fails after some of its rows were written
- **THEN** the response is an error and the trajectory holds exactly the books, words and lookups it held before the upload

### Requirement: POST /trajectories/{id}/uploads imports a vocab.db
`POST /trajectories/{id}/uploads` SHALL take the file's bytes as an `application/octet-stream` body, require the JWT authorizer and answer 200 with the numbers of books, words and lookups added and of lookups skipped, validating against a contract in `app/contracts`. The file SHALL NOT be kept after the import. The route's Lambda timeout SHALL exceed 15 seconds and not exceed 30.

#### Scenario: Upload answers 200 with the counts
- **WHEN** a caller uploads `app/fixtures/vocab-older.db` into their empty `en` → `hu` trajectory
- **THEN** the response is 200 with 4 books, 492 words and 550 lookups added and 0 lookups skipped, and it validates against the contract

#### Scenario: Upload route requires the authorizer
- **WHEN** the app stack is synthesised
- **THEN** `POST /trajectories/{id}/uploads` exists and uses the JWT authorizer

#### Scenario: Upload Lambda outlasts a paused database
- **WHEN** the app stack is synthesised
- **THEN** the Lambda behind `POST /trajectories/{id}/uploads` has a timeout of more than 15 seconds and at most 30 seconds

#### Scenario: Large file is stored
- **WHEN** a test-created file with 2,000 words and 3,000 lookups in an English book is uploaded into an empty `en` → `hu` trajectory
- **THEN** the response reports 2,000 words and 3,000 lookups added, and all of them are stored

### Requirement: Refused files get a fixed message
An unreadable or too large file SHALL be refused with a fixed status and message, storing nothing, and the message SHALL NOT contain a server path. Empty, non-SQLite or table-less files get 400 "This file is not a Kindle vocab.db"; no lookups, 400 "This vocab.db has no lookups"; any other import error, 400 "This vocab.db is damaged and cannot be read"; a body over 4 × 1024 × 1024 bytes, 413 "The file is larger than 4 MB".

#### Scenario: Empty file is not a vocab.db
- **WHEN** a caller uploads an empty body into their trajectory
- **THEN** the response is 400 with the message "This file is not a Kindle vocab.db", and nothing is stored

#### Scenario: Non-SQLite file is not a vocab.db
- **WHEN** a caller uploads a plain text file into their trajectory
- **THEN** the response is 400 with the message "This file is not a Kindle vocab.db", and nothing is stored

#### Scenario: File missing a table is not a vocab.db
- **WHEN** a caller uploads a SQLite file without the `LOOKUPS` table
- **THEN** the response is 400 with the message "This file is not a Kindle vocab.db", and nothing is stored

#### Scenario: File without lookups is refused
- **WHEN** a caller uploads a SQLite file with the `WORDS`, `LOOKUPS` and `BOOK_INFO` tables and no rows in `LOOKUPS`
- **THEN** the response is 400 with the message "This vocab.db has no lookups", and nothing is stored

#### Scenario: Damaged file is refused
- **WHEN** a caller uploads a file whose lookup references a word missing from the file
- **THEN** the response is 400 with the message "This vocab.db is damaged and cannot be read", and nothing is stored

#### Scenario: File over 4 MB is refused with 413
- **WHEN** a caller uploads a body of 4 × 1024 × 1024 + 1 bytes
- **THEN** the response is 413 with the message "The file is larger than 4 MB", and nothing is stored

#### Scenario: Error messages hold no server path
- **WHEN** any upload is refused with 400 or 413
- **THEN** the response's message is exactly one of the fixed messages and contains no file system path

### Requirement: Uploads into other users' trajectories are not found
An upload SHALL act only on the caller's own trajectory. An upload into another user's trajectory, or into an id that does not exist, SHALL get 404 with the message "Trajectory not found", never 403, and SHALL store nothing.

#### Scenario: Upload into another user's trajectory gets 404
- **WHEN** a caller uploads `app/fixtures/vocab.db` into a trajectory that belongs to another user
- **THEN** the response is 404 with the message "Trajectory not found", and that trajectory holds no new rows

#### Scenario: Upload into an unknown trajectory gets 404
- **WHEN** a caller uploads `app/fixtures/vocab.db` into a trajectory id that does not exist
- **THEN** the response is 404 with the message "Trajectory not found"

### Requirement: Web app uploads a vocab.db into a trajectory
Each listed trajectory SHALL have a file field labelled "Kindle vocab.db" and an "Upload" button, disabled until a file is chosen and while an upload runs, when "Uploading…" is shown. The result SHALL be shown at that trajectory as "Added <n> books, <n> words and <n> lookups.", followed by "Skipped <n> lookups from books in other languages." when any were skipped, or "Nothing new in this file." when nothing was added or skipped.

#### Scenario: Upload is disabled until a file is chosen
- **WHEN** a signed-in user's trajectory list is shown and no file is chosen for a trajectory
- **THEN** that trajectory's "Upload" button is disabled

#### Scenario: Upload in progress disables the button
- **WHEN** a signed-in user chooses a file and presses "Upload", and the API has not answered yet
- **THEN** "Uploading…" is shown at that trajectory and its "Upload" button is disabled

#### Scenario: Upload result is shown at the trajectory
- **WHEN** the API answers 4 books, 492 words and 550 lookups added and 0 skipped
- **THEN** "Added 4 books, 492 words and 550 lookups." is shown at that trajectory, with no skipped message

#### Scenario: Skipped lookups are reported
- **WHEN** the API answers an upload with 12 lookups skipped
- **THEN** "Skipped 12 lookups from books in other languages." is shown at that trajectory

#### Scenario: Nothing new is reported
- **WHEN** the API answers an upload with 0 books, 0 words, 0 lookups added and 0 skipped
- **THEN** "Nothing new in this file." is shown at that trajectory

#### Scenario: Upload control fits a phone
- **WHEN** a signed-in user's trajectory list with the upload controls and a result is rendered at 390 × 844 with touch input
- **THEN** no element is wider than the screen, and every file field and button can be seen and tapped

### Requirement: Web app shows upload errors
A file over 4 × 1024 × 1024 bytes SHALL be refused in the browser with "The file is larger than 4 MB" and not sent. When the API refuses a file with a message, the web app SHALL show it as sent; with no usable answer it SHALL show "The upload failed. Please try again." After an error the user SHALL be able to choose another file and upload without reloading.

#### Scenario: Large file is refused in the browser
- **WHEN** a signed-in user chooses a file of 4 × 1024 × 1024 + 1 bytes and presses "Upload"
- **THEN** "The file is larger than 4 MB" is shown at that trajectory and no upload request is sent

#### Scenario: API's refusal message is shown
- **WHEN** the API answers an upload with 400 and the message "This vocab.db has no lookups"
- **THEN** "This vocab.db has no lookups" is shown at that trajectory as the API sent it

#### Scenario: Failed upload without a usable answer
- **WHEN** an upload request fails with no response, or with a response that holds no message
- **THEN** "The upload failed. Please try again." is shown at that trajectory

#### Scenario: Another file can be uploaded after an error
- **WHEN** an upload was refused and the user chooses another file and presses "Upload"
- **THEN** a new upload request is sent and its result is shown, without a page reload
