# vocab-import Specification

## Purpose
Getting a learner's Kindle lookups into the app: parsing `vocab.db` (words, lookups, books), filing words under the matching trajectory, idempotent re-import, and the anonymised fixtures the importer is tested against.

## Requirements

### Requirement: Anonymised fixture keeps the Kindle schema
The anonymiser SHALL produce a SQLite database with exactly the same tables, columns, column types and indexes as its input Kindle `vocab.db`.

#### Scenario: Schema is unchanged
- **WHEN** the anonymiser runs on a Kindle `vocab.db`
- **THEN** the `sqlite_master` table and index definitions of the output equal those of the input

### Requirement: Identifiers are replaced consistently
The anonymiser SHALL replace every book id, book GUID, book ASIN, dictionary ASIN and profile id with a placeholder, and SHALL rewrite the book part of every lookup id. The same original value SHALL map to the same placeholder everywhere, so every reference still resolves.

#### Scenario: No original identifier survives
- **WHEN** the anonymiser runs on an input containing known book ids, GUIDs, ASINs and profile ids
- **THEN** none of those values appears anywhere in the output, including inside lookup ids

#### Scenario: References still resolve
- **WHEN** the anonymiser has produced an output
- **THEN** every `LOOKUPS.book_key` matches a `BOOK_INFO.id` and every `LOOKUPS.word_key` matches a `WORDS.id` in the output

### Requirement: Selected books keep their real content
The anonymiser SHALL keep only the books selected by the caller, their lookups, and the words those lookups reference. For kept rows it SHALL leave the word, stem, language, usage sentence, position, title and authors unchanged.

#### Scenario: Only selected books are kept
- **WHEN** the anonymiser runs with two of five input books selected
- **THEN** the output contains exactly those two books, all of their lookups, and only the words referenced by those lookups

#### Scenario: Sentences are kept verbatim
- **WHEN** a kept lookup has a usage sentence in the input
- **THEN** the corresponding output lookup has the identical usage sentence

### Requirement: Timestamps are shifted, not kept
The anonymiser SHALL shift every timestamp by one constant offset, so that the earliest timestamp in the output is 2020-01-01T00:00:00Z. Order and differences between timestamps SHALL be preserved.

#### Scenario: Earliest timestamp is the fixed epoch
- **WHEN** the anonymiser has produced an output
- **THEN** the smallest timestamp across `WORDS` and `LOOKUPS` equals 1577836800000

#### Scenario: Gaps are preserved
- **WHEN** two input lookups are 90 seconds apart
- **THEN** their output lookups are 90 seconds apart

### Requirement: Older snapshot for re-import tests
Given a share of lookups, the anonymiser SHALL also produce an older snapshot cut at the timestamp of the lookup at that rank. The snapshot contains only the lookups at or before that cutoff and the words and books they reference, and SHALL be a subset of the full output.

#### Scenario: Older snapshot is a subset
- **WHEN** the anonymiser produces a full output and an older snapshot
- **THEN** every row of the snapshot exists identically in the full output, and the full output has at least one lookup the snapshot lacks

### Requirement: Deterministic output
Running the anonymiser twice with the same input and options SHALL produce outputs with identical SQL dumps.

#### Scenario: Two runs agree
- **WHEN** the anonymiser runs twice on the same input with the same options
- **THEN** the SQL dumps of the two outputs are identical

### Requirement: Committed fixtures are anonymised
In the committed fixtures, every book id, GUID, ASIN and dictionary id SHALL be a `fixture-` placeholder or empty, no value SHALL start with `CR!`, and every profile id SHALL be a placeholder or empty. The repository SHALL NOT track the owner's original `vocab.db`.

#### Scenario: Committed fixtures pass the identifier scan
- **WHEN** the test suite scans `app/fixtures/vocab.db` and `app/fixtures/vocab-older.db`
- **THEN** every `BOOK_INFO.id`, `guid` and `asin`, every `DICT_INFO.id` and `asin`, every `LOOKUPS.book_key` and `dict_key`, and the book part of every `LOOKUPS.id` is empty or starts with `fixture-`; no text value starts with `CR!`; and every profile id is empty, null or `fixture-profile`

#### Scenario: Original file is ignored
- **WHEN** git checks whether `docs/vocab.db` is ignored
- **THEN** it reports that the path is ignored

### Requirement: Vocab file is parsed into books, words and lookups
The importer SHALL read a Kindle `vocab.db` at a given path into books (id, title, authors, language), words (id, word, stem, language) and lookups (id, word id, book id, usage sentence exactly as stored, timestamp in epoch milliseconds), taken from `BOOK_INFO`, `WORDS` and `LOOKUPS`.

#### Scenario: Full fixture parses to its known counts
- **WHEN** `app/fixtures/vocab.db` is parsed
- **THEN** the result holds 4 books, 640 words and 733 lookups, and every lookup's word id and book id match a word and a book in the result

#### Scenario: Older fixture parses to its known lookup count
- **WHEN** `app/fixtures/vocab-older.db` is parsed
- **THEN** the result holds 550 lookups

#### Scenario: Fields are carried over as stored
- **WHEN** a test-created file holds a word `en:abhors` with stem `abhor`, a book, and a lookup of that word with a usage sentence and timestamp
- **THEN** the parsed word has id `en:abhors`, word `abhors`, stem `abhor` and its language, and the parsed lookup has the identical usage sentence and the same epoch-millisecond timestamp

### Requirement: The vocab file is read without modification
The importer SHALL open the file read-only and SHALL NOT change it.

#### Scenario: Parsing leaves the file unchanged
- **WHEN** a `vocab.db` is parsed
- **THEN** the file's bytes and modification time are the same as before parsing

### Requirement: Every lookup is kept
The importer SHALL return one lookup for every row in `LOOKUPS`, including repeated lookups of the same word in the same book.

#### Scenario: Repeated lookups are all kept
- **WHEN** a test-created file has three lookups of the same word in the same book
- **THEN** the parsed result holds all three lookups

### Requirement: Dangling references are errors
A lookup whose word or book is missing from the file SHALL cause the import to fail with an error naming the lookup id. Such a lookup SHALL never be silently dropped.

#### Scenario: Lookup with a missing word fails
- **WHEN** a test-created file has a lookup whose `word_key` matches no `WORDS.id`
- **THEN** parsing fails with an error that contains that lookup's id

#### Scenario: Lookup with a missing book fails
- **WHEN** a test-created file has a lookup whose `book_key` matches no `BOOK_INFO.id`
- **THEN** parsing fails with an error that contains that lookup's id

### Requirement: Invalid files are rejected
A file that is not a SQLite database, or that lacks the `WORDS`, `LOOKUPS` or `BOOK_INFO` table, SHALL cause the import to fail with an error that says so.

#### Scenario: Non-SQLite file is rejected
- **WHEN** a plain text file is parsed
- **THEN** parsing fails with an error saying the file is not a SQLite database

#### Scenario: Missing table is rejected
- **WHEN** a test-created SQLite file has `WORDS` and `BOOK_INFO` but no `LOOKUPS` table
- **THEN** parsing fails with an error naming the missing `LOOKUPS` table

### Requirement: A file without lookups is rejected
A file that is a SQLite database with the `WORDS`, `LOOKUPS` and `BOOK_INFO` tables but no rows in `LOOKUPS` SHALL cause the import to fail with the existing import error, with the code `no-lookups` and a message that says the file has no lookups. The check SHALL run after the SQLite and table checks. Rows in `WORDS` or `BOOK_INFO` SHALL NOT change this. Files that are not SQLite or lack a table SHALL keep their current errors.

#### Scenario: Empty lookups table is rejected
- **WHEN** a test-created SQLite file has `WORDS`, `LOOKUPS` and `BOOK_INFO` tables with no rows in any of them
- **THEN** parsing fails with the import error with the code `no-lookups`, and its message says the file has no lookups

#### Scenario: Words and books without lookups are still rejected
- **WHEN** a test-created SQLite file has rows in `WORDS` and `BOOK_INFO` but no rows in `LOOKUPS`
- **THEN** parsing fails with the import error with the code `no-lookups`, and its message says the file has no lookups

#### Scenario: Missing table error takes precedence over no lookups
- **WHEN** a test-created SQLite file has `WORDS` and `BOOK_INFO` tables but no `LOOKUPS` table
- **THEN** parsing fails with an error naming the missing `LOOKUPS` table, not an error about having no lookups

### Requirement: Parse order is deterministic
The importer SHALL return books, words and lookups each sorted by id.

#### Scenario: Lists are sorted by id
- **WHEN** a test-created file whose rows were inserted out of id order is parsed
- **THEN** each of the books, words and lookups lists is in ascending id order, and parsing the file twice gives equal results

### Requirement: Re-import returns only new data
Given already-imported data and a newly parsed file, re-import SHALL return the lookups whose id is not already imported, and the words and books those lookups reference that are not already imported.

#### Scenario: Newer file adds only new lookups
- **WHEN** `app/fixtures/vocab.db` is re-imported over the data parsed from `app/fixtures/vocab-older.db`
- **THEN** exactly 183 lookups are returned, none of whose ids is in the older data

#### Scenario: Re-importing the same file adds nothing
- **WHEN** `app/fixtures/vocab.db` is re-imported over the data parsed from itself
- **THEN** no lookups, words or books are returned

#### Scenario: Only unknown words and books are returned
- **WHEN** a newer test-created file adds lookups of one known word and one new word, in a known book
- **THEN** re-import returns only the new word and no books

### Requirement: Re-import of a newer file without lookups fails
A newer file with no lookups SHALL fail when it is read for re-import, with the same error as a direct import. A newer file that has lookups, none of them new, SHALL still give a re-import result with no lookups, words or books.

#### Scenario: Newer file with no lookups fails when read
- **WHEN** a newer test-created file with the expected tables but no rows in `LOOKUPS` is read for re-import over the data parsed from `app/fixtures/vocab-older.db`
- **THEN** reading the newer file fails with the import error with the code `no-lookups`, and its message says the file has no lookups

#### Scenario: Newer file with only known lookups returns nothing new
- **WHEN** `app/fixtures/vocab-older.db` is re-imported over the data parsed from `app/fixtures/vocab.db`
- **THEN** no lookups, words or books are returned and no error is raised

### Requirement: Re-import equals a direct import
Combining the already-imported data with the data re-import returns SHALL equal parsing the newer file directly, when the newer file contains everything already imported.

#### Scenario: Older plus new equals newer
- **WHEN** the data parsed from `app/fixtures/vocab-older.db` is combined with what re-importing `app/fixtures/vocab.db` returns, and each list is sorted by id
- **THEN** the books, words and lookups equal those of parsing `app/fixtures/vocab.db` directly

### Requirement: Import types and functions are exported
The book, word, lookup and import result types SHALL be exported from `app/contracts/src/index.ts`, and the parse and re-import functions from `app/domain/src/index.ts`. Their tests SHALL use only the committed fixtures and SQLite files they create, never `docs/vocab.db`.

#### Scenario: Importer is usable through the package entry points
- **WHEN** a test imports the parse and re-import functions from the domain package entry point and the types from the contracts package entry point
- **THEN** parsing `app/fixtures/vocab.db` through them returns a value that type-checks as the contracts' import result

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
`POST /trajectories/{id}/uploads` SHALL take the file's bytes as an `application/octet-stream` body, require the JWT authorizer and answer 200 with the numbers of books, words and lookups added and of lookups skipped, validating against a contract in `app/contracts`. The file SHALL NOT be kept after the import. The route's Lambda timeout SHALL be 30 seconds.

#### Scenario: Upload answers 200 with the counts
- **WHEN** a caller uploads `app/fixtures/vocab-older.db` into their empty `en` → `hu` trajectory
- **THEN** the response is 200 with 4 books, 492 words and 550 lookups added and 0 lookups skipped, and it validates against the contract

#### Scenario: Upload route requires the authorizer
- **WHEN** the app stack is synthesised
- **THEN** `POST /trajectories/{id}/uploads` exists and uses the JWT authorizer

#### Scenario: Upload Lambda outlasts a paused database
- **WHEN** the app stack is synthesised
- **THEN** the Lambda behind `POST /trajectories/{id}/uploads` has a timeout of 30 seconds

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
A trajectory's page SHALL have a file field labelled "Kindle vocab.db" and an "Upload" button, disabled until a file is chosen and while an upload runs, when "Uploading…" is shown. The result SHALL be shown on that page as "Added <n> books, <n> words and <n> lookups.", followed by "Skipped <n> lookups from books in other languages." when any were skipped, or "Nothing new in this file." when nothing was added or skipped.

#### Scenario: Upload is disabled until a file is chosen
- **WHEN** a signed-in user opens a trajectory's page and no file is chosen
- **THEN** the "Upload" button is disabled

#### Scenario: Upload in progress disables the button
- **WHEN** a signed-in user chooses a file on a trajectory's page and presses "Upload", and the API has not answered yet
- **THEN** "Uploading…" is shown and the "Upload" button is disabled

#### Scenario: Upload result is shown at the trajectory
- **WHEN** the API answers 4 books, 492 words and 550 lookups added and 0 skipped
- **THEN** "Added 4 books, 492 words and 550 lookups." is shown on that trajectory's page, with no skipped message

#### Scenario: Skipped lookups are reported
- **WHEN** the API answers an upload with 12 lookups skipped
- **THEN** "Skipped 12 lookups from books in other languages." is shown on that trajectory's page

#### Scenario: Nothing new is reported
- **WHEN** the API answers an upload with 0 books, 0 words, 0 lookups added and 0 skipped
- **THEN** "Nothing new in this file." is shown on that trajectory's page

#### Scenario: Upload control fits a phone
- **WHEN** a trajectory's page with the upload controls and a result is rendered at 390 × 844 with touch input
- **THEN** no element is wider than the screen, and the file field and the button can be seen and tapped and are each at least 44px high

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

### Requirement: Web app uploads on a trajectory's Upload page
The upload SHALL be on a trajectory's Upload page only, with three steps that say how to get the file from a Kindle. After an upload that the API accepts, the page SHALL show the new totals without a reload, the result message and "See the words", which SHALL open Words with the new data, for all books, in the default order and on page 1. A refused or failed upload SHALL leave the totals as they were and show no "See the words".

#### Scenario: Trajectory page has the upload controls
- **WHEN** a signed-in user opens the Upload page of one of their trajectories, and then its Practice page, its Words page and the trajectory list
- **THEN** the Upload page has a "Kindle vocab.db" file field and an "Upload" button, and the other three have no file field

#### Scenario: Upload page shows the three steps
- **WHEN** a signed-in user opens a trajectory's Upload page
- **THEN** it shows, in this order, "Connect the Kindle to your computer by USB.", "Choose vocab.db in its system/vocabulary folder. It can be up to 4 MB." and "Only new words are added, so you can upload the same file again."

#### Scenario: Upload on the page shows the same messages
- **WHEN** a signed-in user uploads a file on a trajectory's Upload page and the API has not answered yet, and then answers 0 books, 0 words, 0 lookups added and 0 skipped
- **THEN** "Uploading…" is shown while the upload runs, and is then replaced by "Nothing new in this file."

#### Scenario: First upload fills an empty page
- **WHEN** a signed-in user uploads `app/fixtures/vocab-older.db` on the Upload page of a new `en` → `hu` trajectory
- **THEN** the totals change from "0 books, 0 words, 0 lookups" to "4 books, 492 words, 550 lookups" without a page reload, and "Added 4 books, 492 words and 550 lookups." and "See the words" are shown

#### Scenario: Later upload updates the totals
- **WHEN** a signed-in user then uploads `app/fixtures/vocab.db` on the same page
- **THEN** the totals change to "4 books, 640 words, 733 lookups" without a page reload

#### Scenario: See the words opens Words with the new data
- **WHEN** a signed-in user has seen Words with a book, a sort and page 2 chosen, then opens Upload, uploads a file that adds at least one word, and follows "See the words"
- **THEN** the trajectory's Words page is shown without a page reload, with the new totals, "All books", "Last looked up" and page 1 of a table that holds the new data

#### Scenario: Upload that adds only lookups refreshes the page
- **WHEN** a signed-in user uploads a test-created file whose upload adds one new lookup of an already stored word and no word or book, and then follows "See the words"
- **THEN** the totals show one more lookup, and that word's row on Words shows one more lookup

#### Scenario: Upload that adds nothing leaves the table unchanged
- **WHEN** a signed-in user uploads a file whose upload adds no word and no lookup, such as `app/fixtures/vocab.db` again into a trajectory that holds it
- **THEN** the upload's result message and "See the words" are shown, the totals are as they were, and Words shows the same words as before

#### Scenario: Refused upload leaves the table unchanged
- **WHEN** an upload on a trajectory's Upload page is refused by the browser or the API, or fails with no usable answer
- **THEN** the error message is shown without "See the words", the totals are as they were, and Words shows the same words as before
