## ADDED Requirements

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

## REMOVED Requirements

### Requirement: Practice page shows one word at a time
**Reason**: The buttons "Hint", "Got it" and "Don't know", which its text and scenarios are about, are replaced by "Show the sentence", "I know" and "I don't know" on a card.
**Migration**: "Practice page shows one word at a time on a card" replaces it, with the same behaviour under the new button names. The sentence can now also be shown with the answer.

### Requirement: Practice page saves each answer and shows the result
**Reason**: Its scenarios name the old buttons, and it does not say that a sentence shown after the answer was chosen is no hint, which could not happen before.
**Migration**: "Practice page moves on once the answer is stored" replaces it for saving, the time and the hint, and "Practice result shows a bar and large counts" for the result, whose sentence is unchanged.
