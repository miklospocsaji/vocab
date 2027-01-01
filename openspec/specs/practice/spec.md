# practice Specification

## Purpose
Practising the words of a trajectory: named, fixed sets of random translated words, sessions that go through a set one word at a time, and a stored answer for every word practised, so that later scheduling can build on them.

## Requirements

### Requirement: Practice data is stored in new tables
New migrations SHALL create tables for practice sets with their words, practice sessions with their word order, start time and end time, and answers. The database SHALL reject a second answer for the same word of a session and a second unfinished session of a set. Deleting a trajectory SHALL delete its sets, sessions and answers, including those of deleted sets. Earlier migration files SHALL NOT change.

#### Scenario: Practice tables come from new migrations
- **WHEN** all migrations are applied to an empty database
- **THEN** the tables for practice sets, sessions and answers exist, and no earlier migration file has changed

#### Scenario: Database rejects a second answer for a word of a session
- **WHEN** a second answer for the same word of the same session is inserted directly
- **THEN** the database rejects the insert

#### Scenario: Database rejects a second unfinished session of a set
- **WHEN** a second unfinished session is inserted directly for a set that already has an unfinished session
- **THEN** the database rejects the insert

#### Scenario: Deleting a trajectory deletes its practice data
- **WHEN** a caller deletes a trajectory that has a set with an answered session, and a deleted set whose answers were kept
- **THEN** no practice set, session or answer of that trajectory remains stored

### Requirement: Practice sets are created from random translated words
`POST /trajectories/{id}/practice-sets` SHALL create a set and answer 201 with it. The words SHALL be chosen at random, each at most once and all equally likely, from the trajectory's translated words, and SHALL never change. The number SHALL be whole, from 1 to the number of translated words and at most 100. An optional name SHALL be 1 to 60 characters once trimmed; the default is "<n> random words". Other input SHALL get 400 with a message.

#### Scenario: Set of all translated words holds each word once
- **WHEN** a trajectory holds 4 words, all translated, and the caller creates a set of 4 words
- **THEN** the response is 201 with a set of 4 words that validates against its contract, and the set holds each of the four words exactly once

#### Scenario: Only translated words are chosen
- **WHEN** 3 of a trajectory's 4 words are translated and the caller creates a set of 3 words
- **THEN** the set holds exactly the three translated words

#### Scenario: Every translated word is equally likely
- **WHEN** 1 word is chosen from 4 translated words 4,000 times
- **THEN** each of the four words is chosen between 800 and 1,200 times

#### Scenario: More words than are translated is refused
- **WHEN** a trajectory has 4 translated words and the caller creates a set of 5 words
- **THEN** the response is 400 with a message, and no set is created

#### Scenario: Set of 100 words is the largest
- **WHEN** a trajectory has 101 translated words and the caller creates a set of 100 words and then one of 101 words
- **THEN** the first response is 201 with a set of 100 words, the second is 400 with a message, and one set is stored

#### Scenario: Number that is not a whole number of at least 1 is refused
- **WHEN** the caller creates a set of 0, of -1 or of 2.5 words, or without a number
- **THEN** the response is 400 with a message, and no set is created

#### Scenario: Set without a name is named after its size
- **WHEN** the caller creates a set of 20 words and a set of 1 word, both without a name
- **THEN** the sets are named "20 random words" and "1 random word"

#### Scenario: Practice set name is trimmed
- **WHEN** the caller creates a set with the name "  Evening  "
- **THEN** the set is named "Evening"

#### Scenario: Blank or too long set name is refused
- **WHEN** the caller creates a set with the name "   " or with a 61-character name
- **THEN** the response is 400 with a message, and no set is created

#### Scenario: Two sets may have the same name
- **WHEN** the caller creates two sets named "Evening" in one trajectory
- **THEN** both responses are 201 and both sets are listed

#### Scenario: Later uploads and translations leave a set unchanged
- **WHEN** a set was created, and later an upload adds words to the trajectory, new words are translated and a word of the set is translated again
- **THEN** the set still holds exactly the words it was created with

### Requirement: Practice sets are listed and deleted
`GET /trajectories/{id}/practice-sets` SHALL return the trajectory's sets, newest first, each with its id, name, number of words, creation time and unfinished session if any, and the number of translated words to choose from. `DELETE /trajectories/{id}/practice-sets/{setId}` SHALL answer 204. The set and its sessions SHALL then be gone from every route, and their stored answers SHALL be kept. Responses SHALL validate against contracts in `app/contracts`.

#### Scenario: Sets are listed newest first
- **WHEN** the caller created set A and then set B in a trajectory with 4 translated words, and lists its sets
- **THEN** the response lists B before A, each with its name, number of words and creation time, holds 4 as the number of translated words, and validates against its contract

#### Scenario: Trajectory without sets lists none
- **WHEN** the caller lists the sets of a trajectory with no set and no translated word
- **THEN** the response is 200 with no sets and 0 translated words

#### Scenario: Listed set names its unfinished session
- **WHEN** one set has an unfinished session, another has only an ended session, and the caller lists the sets
- **THEN** only the first set is listed with an unfinished session

#### Scenario: Deleted set is gone but its answers are kept
- **WHEN** the caller deletes a set that has a session with 2 answers
- **THEN** the response is 204, the set is no longer listed, reading its session gets 404, and the 2 answers are still stored

### Requirement: A session holds each word of its set once in random order
`POST /trajectories/{id}/practice-sets/{setId}/sessions` SHALL start a session holding each word of the set once, in a random order fixed at its start, and answer 201. If the set has an unfinished session, it SHALL answer 200 with that one instead. `GET /trajectories/{id}/practice-sessions/{sessionId}` SHALL return the session's words in order, each with its translation, newest sentence that is not blank, and answer if any. Neither SHALL call the translation model.

#### Scenario: Started session holds every word once
- **WHEN** the caller starts a session of a set of 4 words
- **THEN** the response is 201 with a session that validates against its contract, holds each of the 4 words exactly once, and has a start time and no end time

#### Scenario: Session follows the random order it was given
- **WHEN** the random choice is replaced by a fixed order and the caller starts a session
- **THEN** the session's words are in exactly that order, and reading the session again returns the same order

#### Scenario: New session has its own order
- **WHEN** a set's first session has ended, the random choice gives a different order, and the caller starts a second session
- **THEN** the second session has the new order, and the first session's stored order is unchanged

#### Scenario: Starting again returns the unfinished session
- **WHEN** the caller starts a session of a set that has an unfinished session
- **THEN** the response is 200 with that session and its answers, and no new session is stored

#### Scenario: Simultaneous starts give one session
- **WHEN** two requests to start a session of the same set run at the same time
- **THEN** one session is stored, and both responses hold it

#### Scenario: Session gives the newest sentence that is not blank
- **WHEN** a word's newest lookup has a sentence of only spaces, its second newest has no sentence and its third newest has "The thimble rang twice against the glass."
- **THEN** the session holds "The thimble rang twice against the glass." for that word

#### Scenario: Word without a sentence has none in the session
- **WHEN** the only lookup of "gossamer" has no sentence and the caller reads a session holding that word
- **THEN** the session holds no sentence for "gossamer"

#### Scenario: Practising never calls the model
- **WHEN** a caller creates a set, starts a session, answers all its words and reads the session
- **THEN** the translation model is not called

### Requirement: Each answer is stored once when it is given
`POST /trajectories/{id}/practice-sessions/{sessionId}/answers` SHALL store for a word of the session: whether the hint was used, the result (right, wrong or don't know), the answering time in milliseconds sent by the browser, and when it was answered. The first answer of a word SHALL stay; sending one again SHALL succeed and change nothing. An unknown word or invalid value SHALL get 400, and a first answer in an ended session 409, each with a message.

#### Scenario: Answer is stored with its details
- **WHEN** the caller answers "thimble" as right, with the hint used and a time of 5,250 ms, in an unfinished session
- **THEN** the response is 200, and the stored answer holds the session, the word, the hint as used, the result right, 5,250 ms and the time it was answered, while the session is still unfinished

#### Scenario: Same answer sent twice is stored once
- **WHEN** the caller sends the same answer for a word twice
- **THEN** both responses are 200, and one answer is stored with the time it was first answered

#### Scenario: Different second answer keeps the first
- **WHEN** a word is answered as right and the caller then sends wrong for the same word of the same session
- **THEN** the response is 200 with the stored answer, which is still right

#### Scenario: Last answer sent again after the session ended
- **WHEN** the answer of a session's last word ended the session and the caller sends that same answer again
- **THEN** the response is 200, one answer is stored for the word, and the session's end time is unchanged

#### Scenario: Answer for a word outside the session is refused
- **WHEN** the caller sends an answer for a word id the session does not hold
- **THEN** the response is 400 with a message, and nothing is stored

#### Scenario: Invalid answer is refused
- **WHEN** the caller sends an answer with an unknown result, a negative time, or a time that is not a whole number
- **THEN** the response is 400 with a message, and nothing is stored

#### Scenario: Answer after the end is refused
- **WHEN** a session was ended with an unanswered word and the caller sends an answer for that word
- **THEN** the response is 409 with a message, and the word stays unanswered

### Requirement: A session ends once and has a result
A session SHALL end when the answer of its last unanswered word is stored, or on `POST /trajectories/{id}/practice-sessions/{sessionId}/end`, and SHALL store when it ended. Words without an answer SHALL stay unanswered. An ended session SHALL NOT be continued, and ending it again SHALL change nothing. Its result SHALL be its numbers of words, answered words, right, wrong and don't know answers, and answered words with the hint used.

#### Scenario: Last answer ends the session
- **WHEN** the caller answers the last unanswered word of a session
- **THEN** the session has an end time and its set has no unfinished session

#### Scenario: Result counts every kind of answer
- **WHEN** in a session of 4 words one is answered right without a hint, one right with a hint, one wrong and one don't know, both without a hint
- **THEN** the session's result is 4 words, 4 answered, 2 right, 1 wrong, 1 don't know and 1 hint

#### Scenario: Ending early leaves words unanswered
- **WHEN** a session of 4 words has one right answer without a hint and the caller ends it
- **THEN** the session has an end time, its result is 4 words, 1 answered, 1 right, 0 wrong, 0 don't know and 0 hints, and three words have no answer

#### Scenario: Ending twice keeps the first end time
- **WHEN** the caller ends a session that has already ended
- **THEN** the response is 200 with the session's result, and its end time is unchanged

#### Scenario: Starting after the end gives a new session
- **WHEN** a set's session was ended early and the caller starts a session of that set
- **THEN** the response is 201 with a different session in which no word is answered

### Requirement: Practice belongs to its user
Every practice route SHALL require the JWT authorizer and act only on the caller's own trajectories. Another user's or an unknown trajectory, set or session SHALL get 404, never 403, as SHALL a deleted set and its sessions; nothing SHALL be returned, stored or changed. The routes SHALL add no new AWS resource type to the app stack.

#### Scenario: Another user's practice sets get 404
- **WHEN** a second user lists, creates, starts a session of or deletes a practice set in the first user's trajectory
- **THEN** each response is 404, and no set or session is returned, stored or changed

#### Scenario: Another user's session gets 404
- **WHEN** a second user reads, answers or ends a session of the first user
- **THEN** each response is 404, and the session and its answers are unchanged

#### Scenario: Another user's ids under the caller's own trajectory get 404
- **WHEN** a second user uses the first user's set id or session id in a path with the second user's own trajectory id
- **THEN** each response is 404, and nothing is returned, stored or changed

#### Scenario: Unknown practice ids get 404
- **WHEN** a caller uses a trajectory, set or session id that does not exist
- **THEN** the response is 404

#### Scenario: Deleted set cannot be practised
- **WHEN** the caller deletes a set with an unfinished session, and then starts a session of the set or answers or ends the unfinished one
- **THEN** each response is 404, and nothing is stored

#### Scenario: Practice page of an unreadable session shows not found
- **WHEN** a signed-in user opens the practice page of a session for which the API answers 404
- **THEN** "Practice session not found" is shown, with no word and no answer controls

#### Scenario: Practice routes require the authorizer
- **WHEN** the app stack is synthesised
- **THEN** the routes to list, create and delete practice sets, and to start, read, answer and end practice sessions exist, and each uses the JWT authorizer

#### Scenario: Practice adds no new resource type
- **WHEN** the app stack is synthesised
- **THEN** its template has no resource type that was not in the template before this change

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

### Requirement: Practice page shows one word at a time on a card
The practice page SHALL hold only the progress "<i> of <n>", "End Practice", a card with the current word as it was looked up, and its buttons: "I don't know", "I know" and, until pressed, "Show the sentence". That SHALL show the newest sentence that is not blank, with the word marked, and SHALL be offered only when there is one. "I know" SHALL show the meaning with "I was wrong" and "I was right", and "I don't know" the meaning with "Next".

#### Scenario: Word is shown alone with its buttons
- **WHEN** the practice page shows the third word of a session of 20, and that word has a sentence
- **THEN** the page holds the word, "Show the sentence", "I don't know", "I know", "3 of 20" and "End Practice", no sentence, no meaning and no book, and no other link, menu or control

#### Scenario: Button colours come with readable text
- **WHEN** the practice page shows a word, and then its meaning after "I know", in the light and in the dark theme
- **THEN** "I know" and "I was right" are green, "I don't know" and "I was wrong" are red, each shows its text, and each text has a contrast of at least 4.5:1 with its button's colour

#### Scenario: Show the sentence shows the newest sentence
- **WHEN** a signed-in user presses "Show the sentence" on "thimble", whose newest sentence that is not blank is "The thimble rang twice against the glass."
- **THEN** that sentence is shown with only "thimble" marked, "Show the sentence" is gone, "I don't know" and "I know" stay, and no meaning and no book is shown

#### Scenario: Only the whole word is marked, in any case
- **WHEN** the sentence "She started early. Art was her life." is shown for the word "art"
- **THEN** only "Art" is marked, and not the "art" in "started"

#### Scenario: Sentence without the word has no mark
- **WHEN** the sentence shown for a word does not hold the word in the form it was looked up
- **THEN** the whole sentence is shown and nothing in it is marked

#### Scenario: Word without a sentence has no Show the sentence
- **WHEN** the practice page shows "gossamer", whose only lookup has no sentence, and a signed-in user then presses "I know"
- **THEN** "Show the sentence" is offered neither with the word alone nor with its meaning

#### Scenario: I know asks whether that was right
- **WHEN** a signed-in user presses "I know"
- **THEN** "You said you know it. Were you right?", the word and the meaning are shown with "I was wrong" and "I was right", "I know" and "I don't know" are gone, and no answer is sent yet

#### Scenario: I don't know shows the meaning and Next
- **WHEN** a signed-in user presses "I don't know"
- **THEN** "You said you don't know it.", the word and the meaning are shown with "Next", and "I know" and "I don't know" are gone

#### Scenario: Meaning is shown as on the trajectory page
- **WHEN** the meaning of "abhors" is shown, with the lemma "abhor" and two meanings, the second with a hint
- **THEN** "abhors → abhor" and the meanings numbered "1." and "2." are shown, each with its part of speech and translations and the second with its hint, and there is no "Translate again"

#### Scenario: Sentence can be shown with the answer
- **WHEN** a signed-in user presses "I know" or "I don't know" without having shown the word's sentence, and then presses "Show the sentence" once the page is not saving
- **THEN** the sentence is shown together with the meaning, "Show the sentence" is gone, and the answer's other buttons stay

#### Scenario: Shown sentence stays with the meaning
- **WHEN** a signed-in user presses "Show the sentence" and then "I know" or "I don't know"
- **THEN** the sentence is still shown together with the meaning, and "Show the sentence" is not offered

#### Scenario: Practice page fits a phone
- **WHEN** the practice page is rendered at 390 × 844 with touch input, with a 60-character word without spaces, a shown sentence of 500 characters and, after the answer, a five-meaning translation, two books and "Saving failed. Try again."
- **THEN** the page does not scroll, no element is wider than the screen, the word and the sentence wrap, the progress, the card, the message and every button are fully on the screen, and the rest of the card's content is reached by scrolling inside the card

### Requirement: Practice page moves on once the answer is stored
"I was right", "I was wrong" and "I don't know" SHALL send the answer, with the time from showing the word to "I know" or "I don't know", and the hint as used only if the sentence was shown before that choice. The page SHALL move on only once the answer is stored. A failure SHALL show "Saving failed. Try again." and let the same answer be sent again. A reload SHALL show the first unanswered word afresh. After the end, the page SHALL show the session's result.

#### Scenario: Judged answer moves to the next word
- **WHEN** a signed-in user presses "I know" and then "I was right" or "I was wrong", and the API stores the answer
- **THEN** one answer with that result was sent, and the next word is shown alone with its buttons and the progress one higher

#### Scenario: I don't know is sent before Next
- **WHEN** a signed-in user presses "I don't know"
- **THEN** the answer is sent at once, before "Next" is pressed, and pressing "Next" after it is stored shows the next word

#### Scenario: Time stops at I know and includes the sentence
- **WHEN** a word is shown, "Show the sentence" is pressed after 2 seconds, "I know" 3 seconds later and "I was right" 10 seconds after that
- **THEN** the answer is sent with a time of 5,000 ms and the hint as used

#### Scenario: Sentence shown after I know is not a hint
- **WHEN** a signed-in user presses "I know" 4 seconds after the word is shown, then "Show the sentence", and then "I was right" or "I was wrong"
- **THEN** the answer is sent with a time of 4,000 ms and the hint as not used

#### Scenario: Sentence shown after a failed save is not a hint
- **WHEN** a signed-in user presses "I don't know" without having shown the sentence, saving fails, and the user presses "Show the sentence" and then "Next"
- **THEN** the answer is sent again with the same time and the hint as not used

#### Scenario: Page waits until the answer is stored
- **WHEN** a signed-in user presses "I was right" and the API has not answered yet
- **THEN** the same word is still shown, and pressing "I was right" or "I was wrong" again sends no further request

#### Scenario: Failed save can be sent again
- **WHEN** a signed-in user presses "I was right" and the API answers an error or does not answer, and the user then presses "I was right" again and the API stores the answer
- **THEN** "Saving failed. Try again." and the same word are shown after the failure, the same answer with the same time is sent again, and then the next word is shown

#### Scenario: Failed I don't know is sent again with Next
- **WHEN** a signed-in user presses "I don't know", saving fails, and the user presses "Next"
- **THEN** "Saving failed. Try again." is shown after the failure, "Next" sends the same answer again, and the next word is shown only once it is stored

#### Scenario: Last word shows the result
- **WHEN** a session of 4 words ends with one word right, one right after its sentence was shown, one wrong and one "I don't know"
- **THEN** "4 of 4 words: 2 right, 1 wrong, 1 don't know, 1 hint" and a link back to the trajectory are shown, with no word, no answer controls and no "End Practice"

#### Scenario: End Practice shows the result so far
- **WHEN** a signed-in user answers the first of 4 words right without its sentence and presses "End Practice" on the second word
- **THEN** "1 of 4 words: 1 right, 0 wrong, 0 don't know, 0 hints" and a link back to the trajectory are shown

#### Scenario: Hint of an unanswered word is not counted
- **WHEN** a signed-in user presses "Show the sentence" on the first of 4 words, then "I know", and then "End Practice" without judging the answer
- **THEN** no answer is stored for the word, and "0 of 4 words: 0 right, 0 wrong, 0 don't know, 0 hints" is shown

#### Scenario: Reload starts the unanswered word afresh
- **WHEN** a signed-in user answers the first of 4 words, presses "Show the sentence" on the second, waits and reloads the page
- **THEN** the second word is shown with "2 of 4", without its sentence or meaning and with "Show the sentence" offered, its time starts from 0, and an answer without showing the sentence again is stored as without a hint

#### Scenario: Closed page leaves the session unfinished
- **WHEN** a signed-in user closes or reloads the practice page before the last word is answered
- **THEN** the session has no end time and its set shows "Continue"

#### Scenario: Ended session's page shows its result
- **WHEN** a signed-in user reloads the practice page of an ended session
- **THEN** its result and the link back to the trajectory are shown, and no word can be answered

### Requirement: Practice card names the word's books with the answer
With the answer, the card SHALL show "In <book>", or "In <book> and <book>", with every book the word was looked up in, each once, without its subtitle (from ": " on), the one with the newest lookup first. The books SHALL NOT be shown while the word is asked. When they can't be loaded, or are not there yet, the line SHALL be left out, without a message, and practising SHALL go on.

#### Scenario: Book is named once
- **WHEN** a word was looked up three times, each time in "Project Hail Mary", and a signed-in user presses "I know" or "I don't know"
- **THEN** the card shows "In Project Hail Mary"

#### Scenario: Several books are named by their newest lookup
- **WHEN** a word's lookups, newest first, are in "Dune", "Emma", "Dune" and "Ulysses", and its answer is shown
- **THEN** the card shows "In Dune and Emma and Ulysses"

#### Scenario: Book's subtitle is left out
- **WHEN** a word was looked up in "Broken Money: Why Our Financial System Is Failing Us" and "Dune", newest first, and its answer is shown
- **THEN** the card shows "In Broken Money and Dune"

#### Scenario: Books are hidden while the word is asked
- **WHEN** the word's books are loaded, the word has not been answered yet, and its sentence is shown
- **THEN** no book is shown on the page

#### Scenario: Books that can't be loaded are left out
- **WHEN** the request for a word's lookups fails, and a signed-in user presses "I know" and then "I was right"
- **THEN** the meaning is shown with no line of books and no error message, the answer is sent, and the next word is shown once it is stored

#### Scenario: Slow books don't hold up practising
- **WHEN** the request for a word's lookups has not been answered, a signed-in user answers the word and goes on to the next one, and the request is answered after that
- **THEN** the first word's answer was shown without a line of books, and its books are not shown on the next word, neither while it is asked nor with its answer

#### Scenario: Books that arrive late join the shown answer
- **WHEN** a word's answer is shown without its books, and the request for its lookups is answered while the answer is still shown
- **THEN** the line of books is added to the card

### Requirement: Practice card is answered by swiping
While the word is asked, the card SHALL follow a finger or a mouse drag and show "I know" when moved right and "I don't know" when moved left. When let go, 120px or more right SHALL act as "I know", 120px or more left as "I don't know", and 60px or more down as "Show the sentence", by the direction moved furthest. Any other drag SHALL spring back and do nothing. With the answer, only a swipe down SHALL work.

#### Scenario: Swipe right says I know
- **WHEN** a word is asked and a signed-in user drags the card 120px to the right and lets go
- **THEN** the meaning is shown with "I was wrong" and "I was right", and no answer is sent yet

#### Scenario: Swipe left says I don't know
- **WHEN** a word is asked and a signed-in user drags the card 120px to the left and lets go
- **THEN** one "don't know" answer is sent, and the meaning is shown with "Next"

#### Scenario: Swipe down shows the sentence as a hint
- **WHEN** a word with a sentence is asked, and a signed-in user drags the card 60px down and lets go, and later swipes right and presses "I was right"
- **THEN** the sentence was shown while the word was still asked, and the answer is sent with the hint as used

#### Scenario: Shorter swipe springs back
- **WHEN** a word is asked and a signed-in user drags the card 119px to a side, or 59px down, and lets go
- **THEN** the card is back in its place, no sentence and no meaning is shown, and no answer is sent

#### Scenario: Moving card shows what the swipe says
- **WHEN** a word is asked and a signed-in user drags the card to the right, and then to the left, without letting go
- **THEN** the card moves with the finger or the mouse and shows "I know" on it while it is on the right, and "I don't know" while it is on the left

#### Scenario: Card moved back before letting go answers nothing
- **WHEN** a word is asked and a signed-in user drags the card 120px to the right, back to 10px, and lets go
- **THEN** the card is back in its place, and the word is still asked

#### Scenario: Slanting swipe goes the way it moved furthest
- **WHEN** a word with a sentence is asked, and a signed-in user drags the card 140px right and 70px down and lets go, and on another word 130px right and 150px down
- **THEN** the first drag acts as "I know", and the second only shows the sentence

#### Scenario: Interrupted swipe answers nothing
- **WHEN** a word is asked, a signed-in user has dragged the card 140px to the right, and the device cancels the touch before the finger is lifted
- **THEN** the card is back in its place, and the word is still asked

#### Scenario: Mouse swipes like a finger
- **WHEN** a signed-in user drags the card with a mouse 120px right on one word, 120px left on another, and 60px down on a third that has a sentence
- **THEN** each does the same as with a finger

#### Scenario: Swipe down without a sentence to show does nothing
- **WHEN** a signed-in user swipes the card 60px or more down on a word that has no sentence, or whose sentence is already shown
- **THEN** nothing changes on the page and no answer is sent

#### Scenario: Swipe down shows the sentence with the answer
- **WHEN** the answer is shown after "I know", or after "I don't know" once it is stored, without the sentence, and a signed-in user swipes the card 60px down
- **THEN** the sentence is shown together with the meaning

#### Scenario: Sideways swipe with the answer does nothing
- **WHEN** the answer is shown after "I know" or "I don't know", and a signed-in user swipes the card 200px left or right
- **THEN** the same answer is still shown, and no request is sent

#### Scenario: Swipe while saving does nothing
- **WHEN** a signed-in user has pressed "I was right" without having shown the word's sentence, the API has not answered yet, and the user swipes the card down, left or right
- **THEN** nothing changes on the page and no further request is sent

#### Scenario: Long answer scrolls inside the card
- **WHEN** on a 390 × 844 touch screen the answer is longer than the card and its sentence isn't shown, and a signed-in user scrolls the card to its end, drags down until it is back at its top, and then swipes down once more
- **THEN** the drags scroll the answer without showing the sentence and without scrolling the page, and only the last swipe shows the sentence

#### Scenario: Card with a long sentence still takes sideways swipes
- **WHEN** on a 390 × 844 touch screen a word is asked, its shown sentence is longer than the card, and a signed-in user scrolls the card to its end and then swipes 120px to the right
- **THEN** the sentence can be read to its end, and the swipe acts as "I know"

### Requirement: Practice page is answered with the arrow keys
While the word is asked, ← SHALL act as "I don't know" and → as "I know"; after "I know", ← as "I was wrong" and → as "I was right"; after "I don't know", → as "Next". ↓ SHALL act as "Show the sentence" whenever that is offered. A held key SHALL count once. Keys SHALL do nothing while an answer is being saved or the session is being ended, or when pressed with Alt, Ctrl, Shift or Command.

#### Scenario: Arrow keys judge the answer
- **WHEN** a signed-in user presses → on one word and then →, and → on the next word and then ←
- **THEN** each first → shows the meaning, and one "right" answer is sent for the first word and one "wrong" answer for the second

#### Scenario: Arrow keys say I don't know and go on
- **WHEN** a signed-in user presses ← on a word, then ← again after the answer is stored, and then →
- **THEN** one "don't know" answer is sent, the second ← changes nothing, and → shows the next word

#### Scenario: Down key shows the sentence
- **WHEN** a signed-in user presses ↓ on a word with a sentence, once while it is asked, and on another word only after "I know"
- **THEN** each time the sentence is shown, and the first answer is sent with the hint as used and the second with the hint as not used

#### Scenario: Down key without a sentence does nothing
- **WHEN** a signed-in user presses ↓ on a word that has no sentence, before and after "I know"
- **THEN** nothing changes on the page and no answer is sent

#### Scenario: Held key counts once
- **WHEN** a word is asked and a signed-in user holds → down for 3 seconds
- **THEN** the meaning is shown with "I was wrong" and "I was right", and no answer is sent until → is let go and pressed again

#### Scenario: Keys do nothing while an answer is saved
- **WHEN** a signed-in user has pressed "I was right", the API has not answered yet, the user presses →, ← and ↓, and the API then stores the answer
- **THEN** one answer was sent, and the next word is shown alone and unanswered

#### Scenario: Arrow key sends a failed answer again
- **WHEN** saving "I was right" has failed and a signed-in user presses →, or saving "I don't know" has failed and the user presses →
- **THEN** the same answer is sent again, and the next word is shown once it is stored

#### Scenario: Arrow key with Alt answers nothing
- **WHEN** a word is asked and a signed-in user presses Alt and ←
- **THEN** no answer is sent, and the page does not keep the browser from handling the keys

### Requirement: Practice result shows a bar and large counts
The result of an ended session SHALL show "Set finished", or "Practice ended" when a word is unanswered; "<a> of <n> words: <r> right, <w> wrong, <d> don't know, <h> hints"; a bar whose parts are the right, wrong and don't know answers as shares of all words of the session; these three counts and the hints as large numbers, each with its name; and "Back to the trajectory", which SHALL lead to the trajectory's Practice page.

#### Scenario: Result has the sentence, the bar and the counts
- **WHEN** a session of 20 words was ended with 12 answered: 8 right, 1 wrong and 3 don't know, 4 of them with a hint
- **THEN** "Practice ended" and "12 of 20 words: 8 right, 1 wrong, 3 don't know, 4 hints" are shown, 40% of the bar is right, 5% wrong and 15% don't know, the rest is empty, and the large counts are 8 "right", 1 "wrong", 3 "don't know" and 4 "hints"

#### Scenario: Finished set says so
- **WHEN** a session's last word is answered
- **THEN** its result has the heading "Set finished", and the parts of the bar fill it completely

#### Scenario: Result without answers has an empty bar
- **WHEN** a session of 4 words is ended with no word answered
- **THEN** "Practice ended" and "0 of 4 words: 0 right, 0 wrong, 0 don't know, 0 hints" are shown, the bar is empty, and the four large counts are 0

#### Scenario: Single hint is named in the singular
- **WHEN** a session ends with one answer that used a hint
- **THEN** the large count of hints is 1 with the name "hint"

#### Scenario: Practice result fits a phone
- **WHEN** the result of a session of 100 words is rendered at 390 × 844 with touch input
- **THEN** no element is wider than the screen, the four counts with their names are fully visible, and "Back to the trajectory" can be tapped
