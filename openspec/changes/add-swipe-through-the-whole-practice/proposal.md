# Proposal

## Why

The arrow keys go through a whole practice session, but swiping stops at the answer: "I was right", "I was wrong" and "Next" have to be tapped. On a phone that breaks the rhythm at every word, because the thumb has to leave the card for a button and come back for the next word. The card already takes swipes while the word is asked, so the same gesture can carry on through the answer.

## What Changes

- **After "I know"**, a swipe right is "I was right" and a swipe left is "I was wrong".
- **After "I don't know"**, a swipe to either side is "Next".
- **The moving card** shows what letting go would do: "I was right", "I was wrong" or "Next".
- **The key ←** also acts as "Next" after "I don't know". It is the only new key.
- **After "Saving failed. Try again."**, a swipe sends the answer again, as the button does.
- **Unchanged:** everything while the word is asked, down for the sentence at every step, and the limits of 120px sideways and 60px down.
- **The rule that only a swipe down works with the answer is dropped**, in the `practice` spec and in `docs/design-system.md` ("Practice session": the table's Swipe and Key columns, and the line on what a swipe shows).
- Constraints from the issue that later steps must keep:
  - Only the web app changes: no change to the API, the contracts, the database or the infrastructure, and no new dependency. What is stored doesn't change.
  - Every swipe keeps its button.
  - Swipes and keys do nothing while an answer is being saved.
  - A long answer still scrolls inside the card, and scrolling it never answers.
- Out of scope:
  - choosing the swipe direction, which is a separate issue
  - swipes or keys for "End Practice" and on the result page
  - swiping up, and undoing an answer
  - the look and wording of the buttons, including new arrows on them, which the issue does not ask for
  - the clickable prototype in `docs/design/`, which keeps its first behaviour: where the two differ, `docs/design-system.md` wins

### Reasons for the scoping

- **Only `practice` changes.** It holds the rules for the card's swipes and the session's keys. No other capability mentions them.
- **"Practice card is answered by swiping" is replaced, not modified.** A modified requirement must keep all its current scenarios, and "Sideways swipe with the answer does nothing" is now wrong. The requirement is removed and its rules are carried over into three new ones, so that each states one behaviour and can be built and tested by itself:
  - "Practice card is swiped while the word is asked" is the old requirement without its last sentence. Its scenarios are unchanged.
  - "Practice card is swiped with the answer shown" holds the new swipes, and the old scenarios on the sentence and on scrolling a long answer.
  - "Practice card takes one swipe at a time" holds what stops a swipe from doing something by accident.
- **Every other scenario of the old requirement keeps its title**, so its tests stay. Only "Sideways swipe with the answer does nothing" goes, with its test.
- **"Practice page is answered with the arrow keys" is modified:** all its scenarios still fit, and only ← after "I don't know" is different. "Arrow keys say I don't know and go on" and "Arrow key sends a failed answer again" now cover both keys.
- **"Practice page moves on once the answer is stored" does not change:** a swipe does what its button does, and that requirement already says what the buttons send and when the page moves on.
- **Complexity: small**, by the definitions in `openspec/config.yaml`: one capability, and no schema or contract change.

### Choices the issue leaves open

- **What counts as scrolling a long answer:** a drag that ends further up or down than sideways. It never answers, even when it is also 120px or more to a side. A drag that ends further sideways is a swipe, even if the answer scrolled a little under the finger. This is the rule for slanting swipes while the word is asked. A stricter rule, where any scrolling stops the swipe, would make a long answer hard to swipe, because a finger never moves exactly sideways.
- **A drag counts only for the step it began in.** When the step changes while the card is held, for example by a key or a second finger on a button, letting go does nothing. This follows from "the finger must be lifted and swipe again to judge the answer".
- **A drag that began while an answer was being saved does nothing**, even when it is let go after the answer is stored. This is how the card works today: it doesn't move during such a drag, so the user can't see what letting go would do.
- **Swipes also do nothing while the session is being ended**, as today and like the keys and the buttons. Otherwise an answer and the end could overtake each other.
- **After saving "I was right" failed, a swipe left sends "I was wrong"**, and the other way round, because both buttons can be pressed then. Nothing was stored yet, so nothing is overwritten.
- **← held down on an asked word says "I don't know" and stops there.** A held key already counts once. It matters more now that ← is also "Next", so it gets its own scenario.

## Capabilities

### New Capabilities

### Modified Capabilities

- `practice`: the card is also swiped sideways with the answer shown, for "I was right", "I was wrong" and "Next", and ← also acts as "Next".

## Impact

- `app/web/src`: the practice card, its swipes and keys, and the styles for what the moving card shows.
- `app/web/test`: the swipe and key tests. The test that a sideways swipe does nothing with the answer is replaced.
- `docs/design-system.md`: the section "Practice session".
- Users: a sideways swipe on the answer, which did nothing before, now answers or goes on. An answer can't be undone, as with the buttons.
- No change to `app/api`, `app/contracts`, `app/domain`, the database or `infra`, and no new dependency.
