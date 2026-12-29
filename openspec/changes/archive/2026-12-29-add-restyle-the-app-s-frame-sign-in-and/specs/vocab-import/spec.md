## MODIFIED Requirements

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

### Requirement: Web app uploads on a trajectory's page
The upload SHALL be on a trajectory's page only, not in the trajectory list. After an upload that added at least one word or lookup, the totals, book filter and table SHALL show the new data without a reload, keeping the chosen book and sort, going to page 1 and keeping the result message. An upload that added nothing, or was refused or failed, SHALL leave them as they were.

#### Scenario: Trajectory page has the upload controls
- **WHEN** a signed-in user opens the page of one of their trajectories, and then the trajectory list
- **THEN** the trajectory's page has a "Kindle vocab.db" file field and an "Upload" button, and the list has no file field

#### Scenario: Upload on the page shows the same messages
- **WHEN** a signed-in user uploads a file on a trajectory's page and the API has not answered yet, and then answers 0 books, 0 words, 0 lookups added and 0 skipped
- **THEN** "Uploading…" is shown while the upload runs, and is then replaced by "Nothing new in this file."

#### Scenario: First upload fills an empty page
- **WHEN** a signed-in user uploads `app/fixtures/vocab-older.db` on the page of a new `en` → `hu` trajectory
- **THEN** "No words yet. Upload a Kindle vocab.db first." is replaced by "4 books, 492 words, 550 lookups" and the word table, without a page reload, and "Added 4 books, 492 words and 550 lookups." stays visible

#### Scenario: Later upload updates the totals
- **WHEN** a signed-in user then uploads `app/fixtures/vocab.db` on the same page
- **THEN** the totals change to "4 books, 640 words, 733 lookups" without a page reload

#### Scenario: Upload keeps book and sort and returns to page 1
- **WHEN** a signed-in user has chosen a book, a sort and page 2, and an upload on the page adds at least one word
- **THEN** the book filter and table show the new data with the same book and sort, on page 1, and the upload's result message is visible

#### Scenario: Upload that adds only lookups refreshes the page
- **WHEN** a signed-in user on page 2 uploads, on a trajectory's page, a test-created file whose upload adds one new lookup of an already stored word and no word or book
- **THEN** the totals show one more lookup, the table shows the new data on page 1 with the same book and sort, and the upload's result message is visible

#### Scenario: Upload that adds nothing leaves the table unchanged
- **WHEN** a signed-in user on page 2 uploads, on a trajectory's page, a file whose upload adds no word and no lookup, such as `app/fixtures/vocab.db` again into a trajectory that holds it
- **THEN** the upload's result message is shown, and the totals, book filter, table and page are as they were before the upload

#### Scenario: Refused upload leaves the table unchanged
- **WHEN** an upload on a trajectory's page is refused by the browser or the API, or fails with no usable answer
- **THEN** the error message is shown, and the totals, book filter, table and page are as they were before the upload
