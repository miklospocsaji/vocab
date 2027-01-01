## ADDED Requirements

### Requirement: Practice card is swiped while the word is asked
While the word is asked, the card SHALL follow a finger or a mouse drag and show "I know" when moved right and "I don't know" when moved left. When let go, 120px or more right SHALL act as "I know", 120px or more left as "I don't know", and 60px or more down as "Show the sentence", by the direction moved furthest. Any other drag SHALL spring back and do nothing.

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

#### Scenario: Card with a long sentence still takes sideways swipes
- **WHEN** on a 390 × 844 touch screen a word is asked, its shown sentence is longer than the card, and a signed-in user scrolls the card to its end and then swipes 120px to the right
- **THEN** the sentence can be read to its end, and the swipe acts as "I know"

### Requirement: Practice card is swiped with the answer shown
With the answer shown, the card SHALL follow a drag, with the same limits as while the word is asked. After "I know", right SHALL act as "I was right" and left as "I was wrong"; after "I don't know", either side SHALL act as "Next". The card SHALL show that text while it is moved to that side. Down SHALL act as "Show the sentence" whenever that is offered.

#### Scenario: Swipe right says I was right
- **WHEN** the answer is shown after "I know", and a signed-in user drags the card 120px to the right and lets go
- **THEN** one "right" answer is sent, and the next word is shown once it is stored

#### Scenario: Swipe left says I was wrong
- **WHEN** the answer is shown after "I know", and a signed-in user drags the card 120px to the left and lets go
- **THEN** one "wrong" answer is sent, and the next word is shown once it is stored

#### Scenario: Swipe to either side goes on after I don't know
- **WHEN** the answer is shown after "I don't know" and is stored, and a signed-in user swipes the card 120px to the right on one word, and 120px to the left on another
- **THEN** each time the next word is shown, and only one "don't know" answer was sent for each word

#### Scenario: Whole session is swiped through to its result
- **WHEN** a signed-in user swipes right and right again on the first word of a session of 2 words, and left and left again on the second, each time once the page is not saving
- **THEN** "2 of 2 words: 1 right, 0 wrong, 1 don't know, 0 hints" is shown

#### Scenario: Moving card shows how the answer is judged
- **WHEN** the answer is shown after "I know", and a signed-in user drags the card to the right, and then to the left, without letting go
- **THEN** the card moves with the finger or the mouse and shows "I was right" on it while it is on the right, and "I was wrong" while it is on the left, and no answer is sent

#### Scenario: Moving card shows Next on both sides
- **WHEN** the answer is shown after "I don't know" and is stored, and a signed-in user drags the card to the right, and then to the left, without letting go
- **THEN** the card moves with the finger or the mouse and shows "Next" on it on both sides, and the same word is still shown

#### Scenario: Shorter swipe with the answer springs back
- **WHEN** the answer is shown after "I know" or "I don't know", and a signed-in user drags the card 119px to a side, or 59px down, or 120px to a side and back to 10px, and lets go
- **THEN** the card is back in its place, the same answer is still shown without the sentence, and no request is sent

#### Scenario: Slanting swipe with the answer goes the way it moved furthest
- **WHEN** the answer of a word with a sentence is shown after "I know", and a signed-in user drags the card 130px right and 150px down and lets go, and then 140px right and 70px down
- **THEN** the first drag only shows the sentence, and the second sends one "right" answer

#### Scenario: Interrupted swipe with the answer does nothing
- **WHEN** the answer is shown after "I know", a signed-in user has dragged the card 140px to the right, and the device cancels the touch before the finger is lifted
- **THEN** the card is back in its place, the same answer is still shown, and no answer is sent

#### Scenario: Mouse swipes the answer like a finger
- **WHEN** a signed-in user drags the card with a mouse 120px right and 120px left after "I know", each on its own word, and 120px to a side after "I don't know" is stored
- **THEN** each does the same as with a finger

#### Scenario: Swipe down shows the sentence with the answer
- **WHEN** the answer is shown after "I know", or after "I don't know" once it is stored, without the sentence, and a signed-in user swipes the card 60px down
- **THEN** the sentence is shown together with the meaning

#### Scenario: Swipe sends a failed answer again
- **WHEN** saving "I was right" has failed and a signed-in user swipes the card 120px to the right, or saving "I don't know" has failed and the user swipes it 120px to the left or to the right
- **THEN** the same answer with the same time is sent again, and the next word is shown once it is stored

#### Scenario: Long answer scrolls inside the card
- **WHEN** on a 390 × 844 touch screen the answer is longer than the card and its sentence isn't shown, and a signed-in user scrolls the card to its end, drags down until it is back at its top, and then swipes down once more
- **THEN** the drags scroll the answer without showing the sentence and without scrolling the page, and only the last swipe shows the sentence

#### Scenario: Scrolling a long answer never answers
- **WHEN** on a 390 × 844 touch screen the answer is longer than the card, after "I know" or after "I don't know" once it is stored, and a signed-in user drags 200px up and 130px to a side and lets go
- **THEN** the answer is scrolled, the same answer is still shown, and no request is sent

#### Scenario: Long answer still takes sideways swipes
- **WHEN** on a 390 × 844 touch screen the answer is longer than the card, and a signed-in user scrolls it to its end after "I know" and then swipes 120px to the right
- **THEN** one "right" answer is sent, and the next word is shown once it is stored

### Requirement: Practice card takes one swipe at a time
One drag of the practice card SHALL do at most one thing, and only for the step at which it began: asking the word, or showing its answer. Swipes SHALL do nothing, and the card SHALL stay in its place, while an answer is being saved or the session is being ended.

#### Scenario: One swipe does not judge the answer too
- **WHEN** a word is asked and a signed-in user drags the card 300px to the right and lets go once
- **THEN** the meaning is shown with "I was wrong" and "I was right", and no answer is sent until the user swipes again or presses a button or a key

#### Scenario: Card held while the step changes does nothing
- **WHEN** a word is asked, a signed-in user holds the card 140px to the right, presses → so that the meaning is shown, and then lets the card go
- **THEN** the card is back in its place, the meaning is shown with "I was wrong" and "I was right", and no answer is sent

#### Scenario: Swipe while saving does nothing
- **WHEN** a signed-in user has pressed "I was right" without having shown the word's sentence, the API has not answered yet, and the user swipes the card down, left or right
- **THEN** nothing changes on the page and no further request is sent

#### Scenario: Swipe while I don't know is being saved does nothing
- **WHEN** a signed-in user has swiped left on an asked word, the API has not answered yet, and the user swipes the card left or right again
- **THEN** the card stays in its place, the same answer is still shown, and no further request is sent

#### Scenario: Swipe that began while saving does nothing
- **WHEN** "I don't know" is being saved, a signed-in user begins to drag the card, the API then stores the answer, and the user lets go 120px to a side
- **THEN** the same answer is still shown with "Next", and no further request is sent

#### Scenario: Swipe while the session is being ended does nothing
- **WHEN** the answer is shown after "I know", a signed-in user has pressed "End Practice", the API has not answered yet, and the user swipes the card 120px left or right
- **THEN** the same answer is still shown, and no answer is sent

## MODIFIED Requirements

### Requirement: Practice page is answered with the arrow keys
While the word is asked, ← SHALL act as "I don't know" and → as "I know"; after "I know", ← as "I was wrong" and → as "I was right"; after "I don't know", both ← and → as "Next". ↓ SHALL act as "Show the sentence" whenever that is offered. A held key SHALL count once. Keys SHALL do nothing while an answer is being saved or the session is being ended, or when pressed with Alt, Ctrl, Shift or Command.

#### Scenario: Arrow keys judge the answer
- **WHEN** a signed-in user presses → on one word and then →, and → on the next word and then ←
- **THEN** each first → shows the meaning, and one "right" answer is sent for the first word and one "wrong" answer for the second

#### Scenario: Arrow keys say I don't know and go on
- **WHEN** a signed-in user presses ← on a word and then → after the answer is stored, and ← on the next word and then ← again after the answer is stored
- **THEN** one "don't know" answer is sent for each of the two words, and the second key shows the next word each time

#### Scenario: Down key shows the sentence
- **WHEN** a signed-in user presses ↓ on a word with a sentence, once while it is asked, and on another word only after "I know"
- **THEN** each time the sentence is shown, and the first answer is sent with the hint as used and the second with the hint as not used

#### Scenario: Down key without a sentence does nothing
- **WHEN** a signed-in user presses ↓ on a word that has no sentence, before and after "I know"
- **THEN** nothing changes on the page and no answer is sent

#### Scenario: Held key counts once
- **WHEN** a word is asked and a signed-in user holds → down for 3 seconds
- **THEN** the meaning is shown with "I was wrong" and "I was right", and no answer is sent until → is let go and pressed again

#### Scenario: Held left key does not go on
- **WHEN** a word is asked, a signed-in user holds ← down for 3 seconds, and the answer is stored during that time
- **THEN** one "don't know" answer is sent, and the meaning is still shown with "Next" until ← is let go and pressed again

#### Scenario: Keys do nothing while an answer is saved
- **WHEN** a signed-in user has pressed "I was right", the API has not answered yet, the user presses →, ← and ↓, and the API then stores the answer
- **THEN** one answer was sent, and the next word is shown alone and unanswered

#### Scenario: Left key does nothing while I don't know is being saved
- **WHEN** a signed-in user presses ← on a word, the API has not answered yet, the user presses ← again, and the API then stores the answer
- **THEN** one "don't know" answer was sent, and the same word's meaning is still shown with "Next"

#### Scenario: Arrow key sends a failed answer again
- **WHEN** saving "I was right" has failed and a signed-in user presses →, or saving "I don't know" has failed and the user presses ← or →
- **THEN** the same answer is sent again, and the next word is shown once it is stored

#### Scenario: Arrow key with Alt answers nothing
- **WHEN** a word is asked and a signed-in user presses Alt and ←
- **THEN** no answer is sent, and the page does not keep the browser from handling the keys

## REMOVED Requirements

### Requirement: Practice card is answered by swiping
**Reason**: With the answer, only a swipe down worked. Now a swipe sideways also judges the answer or goes on, so the scenario "Sideways swipe with the answer does nothing" no longer holds.
**Migration**: "Practice card is swiped while the word is asked" keeps the rules for the asked word. "Practice card is swiped with the answer shown" and "Practice card takes one swipe at a time" replace the rule for the answer. All other scenarios are carried over with their titles. No stored data changes.
