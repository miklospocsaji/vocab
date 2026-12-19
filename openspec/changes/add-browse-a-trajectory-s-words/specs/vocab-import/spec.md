## ADDED Requirements

### Requirement: Web app uploads on a trajectory's page
A trajectory's page SHALL have the list's upload: the "Kindle vocab.db" field, the "Upload" button and the same messages. The list keeps its upload. After an upload that added at least one word or lookup, the totals, book filter and table SHALL show the new data without a reload, keeping the chosen book and sort, going to page 1 and keeping the result message. An upload that added nothing, or was refused or failed, SHALL leave them as they were.

#### Scenario: Trajectory page has the upload controls
- **WHEN** a signed-in user opens the page of one of their trajectories
- **THEN** a "Kindle vocab.db" file field and an "Upload" button are shown, the button is disabled until a file is chosen, and the trajectory list still has its own upload

#### Scenario: Upload on the page shows the same messages
- **WHEN** a signed-in user uploads a file on a trajectory's page and the API has not answered yet, then answers
- **THEN** "Uploading…" is shown while it runs, and then the same result or error message as the list shows for that answer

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
