## ADDED Requirements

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
While the trajectory's latest run is unfinished, the page SHALL show "Translating: <done> of <total>, <failed> failed", where done counts translated and failed words. It SHALL refresh this without a reload, sending at most one run request every 3 seconds, and disable the three actions. After the run, the page SHALL show "<n> translated, <m> failed", also after a reload, and refresh the translated counts. Browsing, uploading and translating one word SHALL keep working.

#### Scenario: Progress is shown while a run runs
- **WHEN** a signed-in user opens a trajectory's page and the latest run is unfinished with 640 words, 118 translated and 2 failed
- **THEN** "Translating: 120 of 640, 2 failed" is shown

#### Scenario: Progress updates without a reload
- **WHEN** a run is shown in progress and the API then answers 200 translated and 2 failed for it
- **THEN** "Translating: 202 of 640, 2 failed" is shown without a page reload

#### Scenario: Progress is requested at most every three seconds
- **WHEN** a run is shown in progress for 9 seconds
- **THEN** no two run requests were sent less than 3 seconds apart

#### Scenario: Actions are disabled while a run runs
- **WHEN** the latest run is unfinished
- **THEN** "Translate missing", "Translate all" and "Translate selected" are disabled, and paging, the book filter, the sort, the upload and an opened word's "Translate" button still work

#### Scenario: Result is shown when the run ends
- **WHEN** a run in progress ends with 638 translated and 2 failed
- **THEN** "638 translated, 2 failed" is shown, the actions are enabled again, and the translated count and markers show the new translations without a reload

#### Scenario: Result is shown after a reload
- **WHEN** a signed-in user reloads the page of a trajectory whose latest run ended with 638 translated and 2 failed
- **THEN** "638 translated, 2 failed" is shown

#### Scenario: Refused start shows the API's message
- **WHEN** a signed-in user confirms a run and the API answers 409 or 400 with a message
- **THEN** that message is shown as the API sent it

#### Scenario: Run controls fit a phone
- **WHEN** a trajectory page with the three actions, the table's checkboxes, an open confirmation, a run's progress and an opened word with "Translate again" is rendered at 390 × 844 with touch input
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
