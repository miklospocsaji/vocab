## MODIFIED Requirements

### Requirement: Trajectory page has a Practice section
A trajectory's Practice page SHALL list its sets, newest first, each with name, number of words, creation date, "Practise" ("Continue", as main button, while it has an unfinished session) and "Delete", which SHALL ask for confirmation in the page. A "New set" sheet SHALL have "Number of words", buttons that fill in 10, 20 or 30, an optional "Name" and "Create set", and say how many translated words there are. Without any, it SHALL be disabled and the page SHALL lead to Words.

#### Scenario: Form is disabled without translated words
- **WHEN** a signed-in user opens the Practice page of a trajectory into which a `vocab.db` with 4 words was uploaded and nothing is translated
- **THEN** the page says "Translate some words first.", and the fields, "10", "20", "30" and "Create set" are disabled

#### Scenario: Go to words opens the Words page
- **WHEN** a signed-in user follows "Go to words" on the Practice page of a trajectory that has words and no translation
- **THEN** that trajectory's Words page is shown

#### Scenario: Form says how many words there are to choose from
- **WHEN** a signed-in user opens the Practice page of a trajectory with 412 translated words, and of one with 1 translated word
- **THEN** the form says "Random words from your 412 translated words." and "Random words from your 1 translated word."

#### Scenario: Number of words to choose from ignores the book filter
- **WHEN** a signed-in user chooses a book in the book filter on Words of a trajectory with 412 translated words, and then opens Practice
- **THEN** the form still says "Random words from your 412 translated words."

#### Scenario: Form follows new translations without a reload
- **WHEN** nothing is translated in a trajectory of 4 words, a "Translate missing" run started on Words ends with 4 translated, and the user opens Practice with its tab
- **THEN** the form is enabled and says "Random words from your 4 translated words." without a page reload

#### Scenario: Shortcut fills in the number of words
- **WHEN** a trajectory has 412 translated words and a signed-in user presses "20" in the "New set" sheet
- **THEN** "Number of words" holds 20, and no set is created until "Create set" is pressed

#### Scenario: Shortcut above the number of translated words is disabled
- **WHEN** a signed-in user opens the Practice page of a trajectory with 20 translated words
- **THEN** "10" and "20" are enabled and "30" is disabled

#### Scenario: Practice page without sets says so
- **WHEN** a signed-in user opens the Practice page of a trajectory with translated words and no set
- **THEN** "No sets yet. Create one from random translated words." is shown, with the enabled "New set" sheet

#### Scenario: Created set appears first in the list
- **WHEN** a signed-in user enters 4 without a name and presses "Create set", and the API answers 201
- **THEN** "4 random words" appears first in the list with "4 words", its creation date as YYYY-MM-DD in the browser's time zone, "Practise" and "Delete", without a page reload

#### Scenario: Too many words shows a message
- **WHEN** a trajectory has 4 translated words and a signed-in user enters 5 and presses "Create set"
- **THEN** a message is shown and no set is added to the list

#### Scenario: Practise opens a session on its own page
- **WHEN** a signed-in user presses "Practise" on a set
- **THEN** a session of that set is started and its practice page is shown at its own address

#### Scenario: Unfinished session shows Continue
- **WHEN** a set has an unfinished session with one answered word, and a signed-in user opens the trajectory's Practice page and presses the set's "Continue"
- **THEN** the practice page of that same session is shown at its first unanswered word, and no new session is started

#### Scenario: Continue is the main button of an unfinished set
- **WHEN** a trajectory's Practice page lists one set with an unfinished session and one without
- **THEN** the first set has "Continue" in the style of a main button, and the second has "Practise" in the style of an ordinary button

#### Scenario: Back to the trajectory opens Practice
- **WHEN** a signed-in user follows "Back to the trajectory" on the result of a practice session
- **THEN** that trajectory's Practice page is shown at `/trajectories/<id>`

#### Scenario: Delete asks for confirmation in the page
- **WHEN** a signed-in user presses "Delete" on the set "Evening"
- **THEN** the page shows "Delete practice set Evening?" with "Yes, delete" and "Cancel", no browser dialog is opened, and no delete request is sent yet

#### Scenario: Confirmed delete removes the set
- **WHEN** a signed-in user presses "Delete" on a set and then "Yes, delete", and the API answers 204
- **THEN** the set disappears from the list without a page reload

#### Scenario: Cancelled delete keeps the set
- **WHEN** a signed-in user presses "Delete" on a set and then "Cancel"
- **THEN** no delete request is sent, the confirmation closes and the set stays in the list

#### Scenario: Practice section fits a phone
- **WHEN** a trajectory's Practice page with the "New set" sheet, a set with a 60-character name without spaces and an open delete confirmation is rendered at 390 × 844 with touch input
- **THEN** no element is wider than the screen, and every field and button can be tapped
