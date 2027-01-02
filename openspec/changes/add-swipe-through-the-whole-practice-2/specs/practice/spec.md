## REMOVED Requirements

### Requirement: Practice card is answered by swiping
**Reason**: Sideways swipes now work at every step, and swiping up replaces swiping down for the sentence, so several of its scenarios no longer hold.
**Migration**: Replaced by "Every practice step is answered by swiping sideways", "Swiping up shows the sentence", "A swipe goes one way and counts for one step" and "A long practice card scrolls without answering". Users swipe up where they swiped down.

### Requirement: Practice page is answered with the arrow keys
**Reason**: ↑ replaces ↓ for the sentence, and ← now also acts as "Next", so several of its scenarios no longer hold.
**Migration**: Replaced by "Every practice step is answered with the arrow keys". Users press ↑ where they pressed ↓.

## ADDED Requirements

### Requirement: Every practice step is answered by swiping sideways
A card dragged with a finger or a mouse and let go 120px or more to a side SHALL act as a button. While the word is asked, right is "I know" and left "I don't know"; after "I know", right is "I was right" and left "I was wrong"; after "I don't know", both are "Next". The card SHALL follow the drag and, while further to a side than up or down, show that button's name. A card swiped to leave its word SHALL NOT come back, unless saving fails.

#### Scenario: Swipe right says I know
- **WHEN** a word is asked and a signed-in user drags the card 120px to the right and lets go
- **THEN** the meaning is shown with "I was wrong" and "I was right", and no answer is sent yet

#### Scenario: Swipe left says I don't know
- **WHEN** a word is asked and a signed-in user drags the card 120px to the left and lets go
- **THEN** one "don't know" answer is sent, and the meaning is shown with "Next"

#### Scenario: Swipe right says I was right
- **WHEN** the answer is shown after "I know", and a signed-in user drags the card 120px to the right and lets go
- **THEN** one "right" answer is sent, the card does not come back to its place and neither its word nor its meaning is shown any more, at most an empty card, and the next word is shown once the answer is stored

#### Scenario: Swipe left says I was wrong
- **WHEN** the answer is shown after "I know", and a signed-in user drags the card 120px to the left and lets go
- **THEN** one "wrong" answer is sent, the card does not come back to its place and neither its word nor its meaning is shown any more, at most an empty card, and the next word is shown once the answer is stored

#### Scenario: Swipe to either side goes on with Next
- **WHEN** the answer is shown after "I don't know" and is stored, and a signed-in user swipes the card 120px to the left, and on another such word 120px to the right
- **THEN** each swipe shows the next word, and only one "don't know" answer was sent for each word

#### Scenario: Whole session is swiped to its result
- **WHEN** a signed-in user goes through a session of 3 words only by swiping: right and right on the first, right and left on the second, left and left on the third
- **THEN** "3 of 3 words: 1 right, 1 wrong, 1 don't know, 0 hints" is shown

#### Scenario: Moving card shows what the swipe says
- **WHEN** a signed-in user drags the card to the right, and then to the left, without letting go, while the word is asked, after "I know", and after "I don't know" once it is stored
- **THEN** the card moves with the finger or the mouse and shows on it "I know" and then "I don't know" at the first step, "I was right" and then "I was wrong" at the second, and "Next" on both sides at the third

#### Scenario: Card moved further up than sideways names no answer
- **WHEN** a word is asked and a signed-in user drags the card 130px right and 150px up without letting go
- **THEN** the card shows neither "I know" nor "I don't know" on it

#### Scenario: Swipe sends a failed answer again
- **WHEN** saving "I was right" has failed after a swipe and a signed-in user swipes the card 120px right, or saving "I don't know" has failed and the user swipes the card 120px left or right
- **THEN** after the failure the card was in its place again with its word, its meaning and "Saving failed. Try again.", the second swipe sends the same answer again with the same time and hint, the card does not come back while that is saved, and the next word is shown once it is stored

### Requirement: Swiping up shows the sentence
At every step, a card dragged with a finger or a mouse and let go 60px or more up SHALL act as "Show the sentence" while that is offered, and otherwise do nothing. Swiping down SHALL do nothing at any step. If the "Show the sentence" button shows an arrow, the arrow SHALL point up.

#### Scenario: Swipe up shows the sentence as a hint
- **WHEN** a word with a sentence is asked, and a signed-in user drags the card 60px up and lets go, and later swipes right and right again
- **THEN** the sentence was shown while the word was still asked, and the "right" answer is sent with the hint as used

#### Scenario: Swipe up shows the sentence with the answer
- **WHEN** the answer is shown after "I know", or after "I don't know" once it is stored, without the sentence, and a signed-in user swipes the card 60px up
- **THEN** the sentence is shown together with the meaning, the answer's other buttons stay, and the word's answer has the hint as not used

#### Scenario: Swipe up without a sentence to show does nothing
- **WHEN** a signed-in user swipes the card 60px or more up on a word that has no sentence, or whose sentence is already shown, while it is asked and with its answer
- **THEN** nothing changes on the page and no answer is sent

#### Scenario: Swipe down does nothing
- **WHEN** a word's sentence isn't shown yet, and a signed-in user swipes the card 200px down while the word is asked, after "I know", and after "I don't know"
- **THEN** each time the card is back in its place, no sentence is shown, the step is the same and no request is sent

#### Scenario: Arrow on Show the sentence points up
- **WHEN** "Show the sentence" is offered, while the word is asked and with its answer
- **THEN** an arrow shown on the button points up, and a screen reader reads the button as "Show the sentence"

### Requirement: A swipe goes one way and counts for one step
A drag SHALL count by where the card is let go, only in the direction it moved furthest, and only for the step it began in. Any drag that is no swipe by its length, or that the device cancels, SHALL spring back and do nothing. Swipes SHALL do nothing while an answer is being saved or the session is being ended.

#### Scenario: Shorter swipe springs back
- **WHEN** a signed-in user drags the card 119px to a side, or 59px up, and lets go, while the word is asked, after "I know" and after "I don't know"
- **THEN** each time the card is back in its place, no sentence is shown, the step is the same and no request is sent

#### Scenario: Card moved back before letting go answers nothing
- **WHEN** a signed-in user drags the card 120px to the right, back to 10px, and lets go, while the word is asked and after "I know"
- **THEN** each time the card is back in its place, the step is the same and no answer is sent

#### Scenario: Slanting swipe goes the way it moved furthest
- **WHEN** a signed-in user, both while a word with a sentence is asked and after "I know", lets the card go at 140px right and 70px up, at 130px right and 150px up, at 100px right and 70px up, and at 130px right and 150px down
- **THEN** the first drag acts as "I know" or "I was right", the second only shows the sentence, and the third and the fourth do nothing

#### Scenario: Interrupted swipe answers nothing
- **WHEN** a signed-in user has dragged the card 140px to the right, while the word is asked or after "I know", and the device cancels the touch before the finger is lifted
- **THEN** the card is back in its place, the step is the same and no answer is sent

#### Scenario: Mouse swipes like a finger
- **WHEN** a signed-in user drags the card with a mouse 120px to a side or 60px up, while the word is asked, after "I know" and after "I don't know"
- **THEN** each drag does the same as with a finger

#### Scenario: One swipe does not also judge the answer
- **WHEN** a word is asked and a signed-in user drags the card 400px to the right and lets go, and then lifts the finger and swipes 120px to the right again
- **THEN** the first swipe only shows the meaning with "I was wrong" and "I was right" and sends no answer, and the second sends one "right" answer

#### Scenario: Drag counts only for the step it began in
- **WHEN** a word is asked, a signed-in user holds the card 140px to the right, presses → on the keyboard so that the meaning is shown, and then lets the card go
- **THEN** the card is in its place, "I was wrong" and "I was right" are still shown, and no answer is sent

#### Scenario: Swipe while saving does nothing
- **WHEN** a signed-in user has said "I was right" without having shown the word's sentence, the API has not answered yet, and the user swipes the card up, left and right
- **THEN** nothing changes on the page and no further request is sent

#### Scenario: Drag begun while saving does nothing once it is stored
- **WHEN** a signed-in user has said "I don't know", begins to drag the card to the left before the answer is stored, and lets it go at 140px after the answer is stored
- **THEN** the same answer is still shown with "Next", and no further request is sent

#### Scenario: Swipe while the session is being ended does nothing
- **WHEN** a signed-in user has pressed "End Practice", the API has not answered yet, and the user swipes the card up, left and right
- **THEN** nothing changes on the page and no answer is sent

### Requirement: A long practice card scrolls without answering
When the content is longer than the card, a drag up or down SHALL scroll it and SHALL NOT answer. Such a drag SHALL show the sentence only when it goes up and began with the card already scrolled to its end. A drag let go further to a side than up or down SHALL count as a sideways swipe, even if the content scrolled. No drag of a card SHALL scroll the page.

#### Scenario: Long answer is read to its end before up shows the sentence
- **WHEN** on a 390 × 844 touch screen the answer is longer than the card and its sentence isn't shown, and a signed-in user drags up until the card is scrolled to its end, lifts the finger, and then swipes 60px up once more
- **THEN** the earlier drags only scroll the answer, and only the last swipe shows the sentence

#### Scenario: Drag that reaches the end only scrolls
- **WHEN** on a 390 × 844 touch screen a long answer without its sentence is scrolled to 20px before its end, and a signed-in user drags 200px up in one movement and lets go
- **THEN** the answer is scrolled to its end, no sentence is shown and no answer is sent

#### Scenario: Dragging down scrolls a long card back
- **WHEN** on a 390 × 844 touch screen a long answer without its sentence is scrolled to its end, and a signed-in user drags down until it is back at its top, and then swipes down once more
- **THEN** the answer is at its top, no sentence is shown and no answer is sent

#### Scenario: Sideways swipe counts although the card scrolled
- **WHEN** on a 390 × 844 touch screen a long answer is shown after "I know", at its top, and a signed-in user drags the card 130px right and 40px up and lets go
- **THEN** one "right" answer is sent

#### Scenario: Card with a long sentence still takes sideways swipes
- **WHEN** on a 390 × 844 touch screen a word is asked, its shown sentence is longer than the card, and a signed-in user scrolls the card to its end and then swipes 120px to the right
- **THEN** the sentence can be read to its end, and the swipe acts as "I know"

#### Scenario: Page stays in place while the card is dragged
- **WHEN** on a 390 × 844 touch screen a signed-in user drags a short card, and a long card at its top, in its middle and at its end, 300px up and 300px down
- **THEN** the page has not scrolled

### Requirement: Every practice step is answered with the arrow keys
While the word is asked, ← SHALL act as "I don't know" and → as "I know"; after "I know", ← as "I was wrong" and → as "I was right"; after "I don't know", both as "Next". ↑ SHALL act as "Show the sentence" whenever that is offered, and ↓ SHALL do nothing. A held key SHALL count once. Keys SHALL do nothing while an answer is being saved or the session is being ended, or with Alt, Ctrl, Shift or Command.

#### Scenario: Arrow keys judge the answer
- **WHEN** a signed-in user presses → on one word and then →, and → on the next word and then ←
- **THEN** each first → shows the meaning, and one "right" answer is sent for the first word and one "wrong" answer for the second

#### Scenario: Arrow keys say I don't know and go on
- **WHEN** a signed-in user presses ← on a word and, after the answer is stored, ← again, and on the next word ← and, after the answer is stored, →
- **THEN** one "don't know" answer is sent for each word, and each second key shows the next word

#### Scenario: Up key shows the sentence
- **WHEN** a signed-in user presses ↑ on a word with a sentence, once while it is asked, and on another word only after "I know"
- **THEN** each time the sentence is shown, and the first answer is sent with the hint as used and the second with the hint as not used

#### Scenario: Up key without a sentence does nothing
- **WHEN** a signed-in user presses ↑ on a word that has no sentence, before and after "I know"
- **THEN** nothing changes on the page and no answer is sent

#### Scenario: Down key does nothing
- **WHEN** a word's sentence isn't shown yet, and a signed-in user presses ↓ while the word is asked, after "I know" and after "I don't know"
- **THEN** no sentence is shown, the step is the same, no request is sent, and the page does not keep the browser from handling the key

#### Scenario: Held key counts once
- **WHEN** a word is asked and a signed-in user holds → down for 3 seconds, and on another word holds ← down for 3 seconds while its answer is stored
- **THEN** the first word's meaning is shown with "I was wrong" and "I was right" and no answer is sent, and the second word's meaning is still shown with "Next", until the key is let go and pressed again

#### Scenario: Keys do nothing while an answer is saved
- **WHEN** a signed-in user has pressed "I was right", the API has not answered yet, the user presses →, ← and ↑, and the API then stores the answer
- **THEN** one answer was sent, and the next word is shown alone and unanswered

#### Scenario: Keys do nothing while the session is being ended
- **WHEN** a signed-in user has pressed "End Practice", the API has not answered yet, and the user presses →, ← and ↑
- **THEN** nothing changes on the page and no answer is sent

#### Scenario: Arrow key sends a failed answer again
- **WHEN** saving "I was right" has failed and a signed-in user presses →, or saving "I don't know" has failed and the user presses ← or →
- **THEN** the same answer is sent again, and the next word is shown once it is stored

#### Scenario: Arrow key with Alt answers nothing
- **WHEN** a word is asked and a signed-in user presses Alt and ←
- **THEN** no answer is sent, and the page does not keep the browser from handling the keys
