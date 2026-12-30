## ADDED Requirements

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

## REMOVED Requirements

### Requirement: Web app uploads on a trajectory's page
**Reason**: The upload moves to a page of its own, without the book filter and the table, so an upload can no longer refresh them in place or keep the chosen book and sort.
**Migration**: "Web app uploads on a trajectory's Upload page" replaces it. After an upload, "See the words" opens Words with the new data.
