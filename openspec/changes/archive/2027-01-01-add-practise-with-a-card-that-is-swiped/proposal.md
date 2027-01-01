# Proposal

## Why

Practising works, but the session page still has its first, plain look: a word with three coloured buttons. The approved design (ADR 0009) makes practice a card that is answered by swiping, with the arrow keys or with buttons, which is quicker on a phone and at a desk. The frame, the list and the trajectory's pages already follow the design, so the session and its result are next. The answer also gets the books the word was looked up in, which helps to remember it.

## What Changes

- **The card** holds the word alone while it is asked. "Show the sentence", "I don't know" and "I know" replace "Hint", "Don't know" and "Got it". The word is marked in its sentence.
- **With the answer**, the card also shows the books the word was looked up in, without their subtitles, and "Show the sentence" still works if the sentence isn't shown yet.
- **Swiping** with a finger or a mouse: right is "I know", left is "I don't know", down is "Show the sentence". With the answer, only down works.
- **Arrow keys** do what the buttons do, also for "I was wrong", "I was right" and "Next".
- **The hint** counts as used only if the sentence was shown before "I know" or "I don't know". This had no meaning before, because the sentence could not be shown after the answer.
- **The result** keeps its sentence and gets a heading, a bar and four large counts.
- Constraints from the issue that later steps must keep:
  - Only the web app changes: no change to the API, the contracts, the database or the infrastructure, and no new dependency. The answers stay `right`, `wrong` and `dont-know`.
  - The books come from the existing `GET /trajectories/{id}/words/{wordId}/lookups`.
  - Every swipe has a button that does the same.
  - At 390 × 844 the card and its buttons fit without scrolling the page, and a long answer scrolls inside the card.
  - The page has no header and no tabs.
  - The look follows `docs/design-system.md` ("Practice session") and the prototype's "Practice session", "Practice result" and "Saving an answer fails" in `docs/design/`. This includes the progress bar, the edge of the next card behind the current one, and no motion under `prefers-reduced-motion`.
- Out of scope:
  - choosing words by book, scheduling, a status per word, example sentences and swiping up, which the prototype shows only under "Later features"
  - how a set is created
  - the wording of "Practice session not found", for which the prototype has a longer text that the issue does not ask for

### Reasons for the scoping

- **Only `practice` changes.** It describes the session page and its result.
- **`navigation` does not change:** it already says that a session and its result have no header and no tabs, and that every control is at least 44px high.
- **`trajectories` does not change:** its lookups route is used as it is.
- **Two requirements are replaced:** "Practice page shows one word at a time" and "Practice page saves each answer and shows the result". They are removed and added again under new names, not modified, because a modified requirement must keep all its current scenarios, and seven of those are named after or describe the old buttons. Everything else they say is carried over: the scenarios that still fit keep their titles, and the seven have a successor with the new button names:
  - "Hint shows the newest sentence" is now "Show the sentence shows the newest sentence"
  - "Word without a sentence has no Hint" is now "Word without a sentence has no Show the sentence"
  - "Got it asks whether the thought was right" is now "I know asks whether that was right"
  - "Don't know shows the meaning and Next" is now "I don't know shows the meaning and Next"
  - "Don't know is sent before Next" is now "I don't know is sent before Next"
  - "Time stops at Got it and includes the hint" is now "Time stops at I know and includes the sentence"
  - "Failed Don't know is sent again with Next" is now "Failed I don't know is sent again with Next"
- **Four more requirements are added**, one each for the books, the swipes, the keys and the result, so that each can be built and tested by itself. The result's sentence moves there from the second replaced requirement, to be with the bar and the counts.
- **"Each answer is stored once when it is given" does not change:** it describes the API, which stores the hint as the page sends it.
- **Complexity: small**, by the definitions in `openspec/config.yaml`: one capability, and no schema or contract change. The page itself is rebuilt, so the work is at the upper end of small.

### Choices the issue leaves open

- **A sideways swipe counts from 120px**, not from the issue's and the prototype's shorter distance: the owner tried that at acceptance and found it too small to make a decision with. Down stays at 60px.
- **The limits themselves count:** exactly 120px sideways or 60px down is a swipe, since the issue says "from".
- **A slanting swipe goes in the direction moved furthest.** The issue gives two limits that can both be passed. This way the result is what the movement looks like.
- **The place where the card is let go decides**, so a user who changes their mind can move it back.
- **A longer answer scrolls first:** dragging down in a card that is scrolled down scrolls it back up. Only from its top does it show the sentence. Otherwise a user could not scroll back without showing the sentence.
- **Swipes do nothing while an answer is saved**, like the keys and the buttons.
- **Arrow keys pressed with Alt, Ctrl, Shift or the Command key do nothing here**, because Alt and ← is the browser's Back.
- **The word is marked once**, at its first place in the sentence as a whole word, ignoring case. A sentence that does not hold the word in that form is shown without a mark.
- **Books are in the order of their newest lookup**, and two books that read the same without their subtitle are named once. A book without a stored title is left out.
- **Three or more books are joined with "and"**, as in the prototype: "In A and B and C".
- **Books that arrive late are added** to the answer while it is still shown. They are never shown on another word.
- **No message is shown when the books can't be loaded**, as the design system says to leave the line out.
- **The result's heading** is "Set finished", or "Practice ended" when words are left, as in the prototype. The issue names only the bar and the counts, but asks to follow "Practice result".
- **The arrows on the prototype's buttons are decoration.** The buttons' names are the texts in the issue, for screen readers and tests.
- **After a failed save**, "I was right" and "I was wrong" can both still be pressed, as today.

## Capabilities

### New Capabilities

### Modified Capabilities

- `practice`: the session page as a card with new buttons, swipes, arrow keys and the word's books, what counts as a hint, and the result with its bar and large counts.

## Impact

- `app/web/src`: the practice session page and its result, with a CSS file beside the page, and the request for a word's lookups, which the page now makes for each word it shows.
- `app/web/test`: the tests of the session, its answers and its result use the new button names, and get cases for swipes, keys, books and the hint.
- Users: the buttons have new names, and "Hint" is now "Show the sentence". Unfinished sessions can be continued, and stored answers keep their meaning.
- No change to `app/api`, `app/contracts`, `app/domain`, the database or `infra`, and no new dependency.
