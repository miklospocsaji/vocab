# Tasks

- [x] 1.1 Practice card with its new buttons, texts and look
  - Scenarios: Word is shown alone with its buttons; Button colours come with readable text; Word without a sentence has no Show the sentence; I know asks whether that was right; I don't know shows the meaning and Next; Meaning is shown as on the trajectory page; Shown sentence stays with the meaning; Judged answer moves to the next word; I don't know is sent before Next; Time stops at I know and includes the sentence; Page waits until the answer is stored; Failed save can be sent again; Failed I don't know is sent again with Next; Last word shows the result; End Practice shows the result so far; Hint of an unanswered word is not counted; Reload starts the unanswered word afresh; Closed page leaves the session unfinished; Ended session's page shows its result
  - Files: app/web/src/PracticePage.tsx, app/web/src/PracticeCard.tsx, app/web/src/PracticePage.css, app/web/src/design.css
  - Tests: app/web/test/PracticePage.test.tsx, app/web/test/PracticeAnswers.test.tsx, app/web/test/PracticeResult.test.tsx, app/web/test/PracticeSectionSets.test.tsx, app/web/test/ControlHeights.test.tsx
  - Notes for the source: `PracticePage.tsx` keeps loading the session and sending; the word with its card and buttons moves to `PracticeCard.tsx`. Look: progress with its bar, the next card's edge, `.btn.know` and `.btn.dont`, no inline styles, all after the design system and the prototype. `main` gets a class, and as this is the last page without one, the `main:not([class])` block at the end of `design.css` goes. The arrows on the buttons are `aria-hidden`. `SessionResult` keeps its content until 1.7. What is stored does not change here.
  - Notes for the tests: most are the existing ones with the new button names and scenario titles. The other tests that press the old buttons must change now too: "Hint shows the newest sentence" gets its new title and button name (its mark comes in 1.2), "Practice page fits a phone" its button names and heights read from the stylesheets instead of inline styles (its final form comes in 1.3), and "Practice controls are 44px high on a phone" (`navigation`) its button names. Vitest leaves imported CSS empty: `test/styles.ts` shows how a test puts stylesheets into the document.

- [x] 1.2 Marked word, and the sentence shown with the answer
  - Depends on: 1.1
  - Scenarios: Show the sentence shows the newest sentence; Only the whole word is marked, in any case; Sentence without the word has no mark; Sentence can be shown with the answer; Sentence shown after I know is not a hint; Sentence shown after a failed save is not a hint
  - Files: app/web/src/MarkedSentence.tsx, app/web/src/PracticeCard.tsx, app/web/src/PracticePage.css
  - Tests: app/web/test/PracticePage.test.tsx, app/web/test/PracticeAnswers.test.tsx
  - Notes: one `<mark>`, at the first place where the word stands whole, ignoring case; letters with accents are letters, and characters of the word that mean something in a regular expression are taken as they are. Whether the hint was used is fixed together with the time, at "I know" or "I don't know", apart from whether the sentence is on the card. "Show the sentence" is disabled while saving, like the other buttons.

- [x] 1.3 Books of the word with the answer
  - Depends on: 1.2
  - Scenarios: Book is named once; Several books are named by their newest lookup; Book's subtitle is left out; Books are hidden while the word is asked; Books that can't be loaded are left out; Slow books don't hold up practising; Books that arrive late join the shown answer; Practice page fits a phone
  - Files: app/web/src/PracticePage.tsx, app/web/src/PracticeCard.tsx, app/web/src/PracticePage.css
  - Tests: app/web/test/PracticeBooks.test.tsx, app/web/test/PracticeResult.test.tsx
  - Notes: the page asks for the lookups with the existing `listWordLookups` (no book given) when a word is shown, and ignores an answer that comes after the word has gone. Titles lose everything from ": " on, then each is named once; lookups without a title are left out. "Practice page fits a phone" stands in `PracticeResult.test.tsx`; it now covers the shown sentence, the meaning, two books and the failure message, and that only the card scrolls. The result's part of it goes to 1.7.

- [ ] 1.4 Swiping the card while the word is asked
  - Depends on: 1.2
  - Scenarios: Swipe right says I know; Swipe left says I don't know; Swipe down shows the sentence as a hint; Shorter swipe springs back; Moving card shows what the swipe says; Card moved back before letting go answers nothing; Slanting swipe goes the way it moved furthest; Interrupted swipe answers nothing; Mouse swipes like a finger; Swipe down without a sentence to show does nothing
  - Files: app/web/src/useCardSwipe.ts, app/web/src/PracticeCard.tsx, app/web/src/PracticePage.css
  - Tests: app/web/test/PracticeSwipe.test.tsx
  - Notes: pointer events, for touch and mouse alike, in a hook that knows nothing of answers; a swipe calls what the button calls. 120px and 60px themselves count, and the place where the card is let go decides. The card's text must not be selected by a mouse drag. No motion under `prefers-reduced-motion`. What a swipe does with the answer, and scrolling, come in 1.5.

- [ ] 1.5 Swiping with the answer, while saving and in a card that scrolls
  - Depends on: 1.3, 1.4
  - Scenarios: Swipe down shows the sentence with the answer; Sideways swipe with the answer does nothing; Swipe while saving does nothing; Long answer scrolls inside the card; Card with a long sentence still takes sideways swipes
  - Files: app/web/src/useCardSwipe.ts, app/web/src/PracticeCard.tsx, app/web/src/PracticePage.css
  - Tests: app/web/test/PracticeSwipe.test.tsx
  - Notes: a drag down that starts in a card scrolled away from its top scrolls it back and never shows the sentence, not even when it reaches the top on the way; only one that starts at the top does. A browser that takes over a touch to scroll cancels its pointer, so `touch-action` and the scrolling have to be decided together. Sideways swipes work wherever the card is scrolled to.

- [x] 1.6 Arrow keys
  - Depends on: 1.2
  - Scenarios: Arrow keys judge the answer; Arrow keys say I don't know and go on; Down key shows the sentence; Down key without a sentence does nothing; Held key counts once; Keys do nothing while an answer is saved; Arrow key sends a failed answer again; Arrow key with Alt answers nothing
  - Files: app/web/src/useArrowKeys.ts, app/web/src/PracticeCard.tsx
  - Tests: app/web/test/PracticeKeys.test.tsx
  - Notes: a key calls what the button calls, wherever the focus is. Repeated `keydown` events are ignored, also when a held key meets the next step or the next word. Keys also do nothing while the session is being ended. With Alt, Ctrl, Shift or Command the event is left alone, without `preventDefault`.

- [x] 1.7 Result with its heading, bar and large counts
  - Depends on: 1.1, 1.3
  - Scenarios: Result has the sentence, the bar and the counts; Finished set says so; Result without answers has an empty bar; Single hint is named in the singular; Practice result fits a phone
  - Files: app/web/src/PracticeResult.tsx, app/web/src/PracticePage.tsx, app/web/src/PracticePage.css
  - Tests: app/web/test/PracticeResult.test.tsx
  - Notes: `SessionResult` moves out of `PracticePage.tsx`. The bar is `.bar`, `aria-hidden`, with a part each for right, wrong and don't know as a share of all words of the session; those widths are the only inline styles. The result's sentence and "Back to the trajectory" stay as they are.

## Not in a task

- The comment on the answer's time in `app/contracts/src/practice.ts` still names "Got it" and "Don't know". The change leaves the contracts alone, so this is left to the owner.
- The unit tests have no layout. Fitting 390 × 844, scrolling inside the card, and swiping with a real finger need a look in a browser.
