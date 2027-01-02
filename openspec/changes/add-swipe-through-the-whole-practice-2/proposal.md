# Proposal

## Why

The arrow keys go through a whole practice session, but swiping stops at the answer: "I was right", "I was wrong" and "Next" have to be tapped. On a phone, where practice is mostly swiped, that breaks the rhythm at every word. The sentence comes by swiping the word down, while the owner wants it to come by swiping up. This change makes every step of a session work by swiping, with the arrow key that points the same way. It replaces issue #76, whose proposal covered only the sideways swipes with the answer.

## What Changes

- **Sideways swipes work at every step.** While the word is asked, right is "I know" and left is "I don't know", as today. After "I know", right is "I was right" and left is "I was wrong". After "I don't know", either side is "Next".
- **BREAKING: up replaces down for the sentence.** Swiping up and ↑ act as "Show the sentence" at every step, if there is one that isn't shown yet. Swiping down and ↓ no longer do anything. An arrow on the "Show the sentence" button points up.
- **← also acts as "Next".** The other sideways keys stay as they are.
- **The moving card names what letting go would do**, now also "I was right", "I was wrong" and "Next".
- **One swipe does one thing.** A drag counts only for the step it began in, so judging an answer takes a second swipe.
- **A card swiped to "I was right" or "I was wrong" doesn't come back.** It disappears, and its place may show an empty card until the next word is there. Only if saving fails does the card come back.
- **After "Saving failed. Try again."** a swipe sends the answer again, as the button does.
- **Long cards:** dragging up scrolls a card that is longer than the screen. It shows the sentence only when the drag begins with the card already scrolled to its end. Scrolling never answers, and the page never scrolls while the card is dragged.
- **The design rules follow:** `docs/design-system.md` ("Practice session") describes the new swipes and keys, and its "Later features" no longer reserves swiping up for ignoring a word.
- Constraints from the issue that later steps must keep:
  - Only the web app changes: no change to the API, the contracts, the database or the infrastructure, and no new dependency.
  - Every swipe keeps its button.
  - What is stored doesn't change, and a sentence shown before the answer still counts as a hint.
  - The limits stay at 120px sideways, and at 60px up as it was down.
- Out of scope:
  - choosing the swipe direction, which is issue #77
  - ignoring a word, and any new use for swiping down or ↓; a later issue chooses another gesture for ignoring
  - swipes or keys for "End Practice" and on the result page
  - undoing an answer
  - the clickable prototype in `docs/design/`, which goes on showing the sentence on a swipe down

### Reasons for the scoping

- **Only `practice` changes.** It describes the session page, its swipes and its keys. `navigation` only covers the page's missing header and the size of its controls, and the other capabilities don't describe the session page.
- **Two requirements are replaced:** "Practice card is answered by swiping" and "Practice page is answered with the arrow keys". They are removed and added again under new names, not modified, because a modified requirement must keep all its current scenarios. Several of those are named after swiping or pressing down, and "Sideways swipe with the answer does nothing" is now the opposite of what is wanted. Everything that still holds is carried over, with the same scenario titles where they fit.
- **The swipes become four requirements**, since one would be longer than a requirement may be: swiping sideways, swiping up, what counts as a swipe, and long cards. Each can be built and tested by itself.
- **"Practice page shows one word at a time on a card" does not change:** it describes the buttons, which stay, and says nothing about swipes or the direction of an arrow.
- **"Practice page moves on once the answer is stored" does not change:** a swipe acts as a button, so its rules on time, hints and failed saves apply to swipes as they are. Its scenario "Page waits until the answer is stored", where the same word is still shown, is about pressing the button. After a swipe the page waits too, but without the word.
- **Complexity: small**, by the definitions in `openspec/config.yaml`: one capability, and no schema or contract change.

### Choices the issue leaves open

- **The limits themselves count**, as today: exactly 120px sideways or 60px up is a swipe.
- **The place where the card is let go decides**, as today, so a user who changes their mind can move the card back.
- **The furthest direction decides alone.** A drag of 100px right and 70px up moved furthest to the right but not far enough, so it does nothing, although 60px up was passed. A drag that moved equally far both ways counts as sideways, as today.
- **The card names a button only while it is further to a side than up or down.** Today it names one whenever it is a little to a side. The issue wants the card to show what letting go would do, and a drag that is further up would show the sentence, so an answer's name on it would be wrong. The name appears before 120px are reached, as today.
- **After a failed save of "I was right" or "I was wrong"**, each side still acts as its own button, so a swipe to the other side sends the other answer. The buttons and keys do the same today.
- **A card swiped to leave its word stays away until the next word or the result is shown.** The owner asked for this at acceptance: a card that fell back looked like a failed swipe, and a second try then answered the next word. It holds for "I was right" and "I was wrong", and for a "Next" that sends a failed "I don't know" again, since that waits in the same way. If saving fails, the card comes back with its word and the message, because the answer has to be sent again from it. With a button or a key, the card stays in its place while the answer is saved, as today, since nothing was swiped away.
- **A drag that began while an answer was being saved does nothing**, also when it is let go after the answer is stored. It began at a step that took no swipes.
- **↑ shows the sentence on a long card wherever it is scrolled.** The rule about the end of the card is there to tell a swipe from scrolling with a finger, and the issue gives it only for drags.
- **↓, and ↑ when there is no sentence to show, are left to the browser**, which may scroll a long card with them, as for every key that the page doesn't use.
- **Where a sentence appears on a long card does not change:** it is shown in the same place as with the button.

## Capabilities

### New Capabilities

### Modified Capabilities

- `practice`: swiping sideways works at every step of a session, up replaces down for the sentence with a finger, a mouse and the keys, ← also acts as "Next", and dragging a long card scrolls it without answering.

## Impact

- `app/web/src`: the practice card with its swipes and arrow keys, and the arrow on "Show the sentence".
- `app/web/test`: the tests for swipes and keys follow the new scenarios; those for swiping down, ↓ and the sideways swipe that did nothing go.
- `docs/design-system.md`: the swipes and keys in "Practice session", including "down only" with the answer and the 60px down, and the line on ignoring a word by swiping up in "Later features".
- `docs/adr/0009-design-direction.md` says that down shows the sentence. It needs a dated note that up replaced it, unless the owner prefers a new ADR.
- Users: whoever is used to swiping down or ↓ for the sentence has to swipe up or press ↑. Unfinished sessions can be continued, and stored answers keep their meaning.
- No change to `app/api`, `app/contracts`, `app/domain`, the database or `infra`, and no new dependency.
