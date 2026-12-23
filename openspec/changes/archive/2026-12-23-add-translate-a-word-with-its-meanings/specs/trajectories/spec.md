## ADDED Requirements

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
