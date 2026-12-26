# Proposal

## Why

Words can be uploaded, browsed and translated, but not practised, and practising is what the app is for. Translating many words at once has just shipped, so trajectories now hold enough translated words to practise. This first part of practice lets a user create a set of random translated words and go through it one word at a time. Every answer is stored from the start, with its result, hint use and time, so that FSRS can schedule words later from real data.

## What Changes

- **Practice sets:** a user creates a named, fixed set of 1 to 100 random words from a trajectory's translated words, lists the sets and deletes them. A deleted set and its sessions are gone from the app, but the stored answers are kept for later scheduling.
- **Practice sessions:** each time through a set is a session that holds every word once, in its own random order. A set has at most one unfinished session, which can be continued. An ended session cannot.
- **Answers:** each answered word is stored at once and only once, with the session, the word, whether the hint was used, the result (right, wrong or don't know), the time measured in the browser and when it was answered.
- **API:** new routes under `/trajectories/{id}/practice-sets` and `/trajectories/{id}/practice-sessions`, all behind the JWT authorizer. Another user's data gets 404.
- **Trajectory page:** a new "Practice" section with the form to create a set and the list of sets with "Practise" or "Continue" and "Delete", which is confirmed in the page.
- **Practice page:** a new page with only the current word, its answer controls, the progress and "End Practice". It shows the newest sentence as a hint, shows the meaning after "Got it" or "Don't know", saves each answer before moving on, and shows the result at the end.
- **Storage:** new tables from new migrations. Deleting a trajectory deletes all its practice data, including the answers of deleted sets.
- Constraints from the issue that later steps must keep:
  - Choosing the next word is separate from the rest of the practice code, so FSRS can replace it later.
  - Tests can replace the random choices with a fixed order.
  - The existing display of a translation is reused, and practising never calls the translation model.
  - There is no new dependency and no new AWS resource type.
  - All code is in `app/*/src`, `app/*/test`, `app/contracts`, `infra/src/app/**` and `infra/test/**`.
- Out of scope:
  - FSRS, and any other way to choose a set's words, such as by book
  - showing the meaning and asking for the foreign word
  - editing or renaming a set
  - a list of past sessions, and statistics
  - dictionary example sentences
  - practising offline, and keyboard shortcuts
  - marking words as known or ignored, which the brief lists but the issue does not ask for
  - editing `docs/brief.md`, which is outside the paths the issue allows

### Reasons for the scoping

- **Capability:** everything is in `practice`, including the section on the trajectory page and the deletion of practice data with its trajectory. The issue says so. `practice` is in the approved list in `openspec/config.yaml` and the brief, but has no spec yet, so it is new. No requirement of `trajectories`, `enrichment` or `auth` changes: the trajectory page and `DELETE /trajectories/{id}` only gain behaviour.
- **Differences from the brief:** the brief's "Practice" section asks for FSRS scheduling and for the word in its sentence first, and its "UX process" section asks for prototypes before UI work. The issue states that the owner decided otherwise for this part: random words, the word alone with its sentence only as a hint, and no waiting for prototypes.
- **Requirement grouping:** a change holds at most 10 deltas and this one uses all 10, so closely related behaviour shares a requirement. The scenarios keep each case testable on its own.
- **Complexity: large.** Only one capability changes, but the change adds API routes to the app stack, new tables and new contracts, and must keep each user's practice data invisible to other users. `openspec/config.yaml` rates new infrastructure and anything touching security as large, and the owner accepted that rating for the comparable `add-create-list-rename-and-delete` change.

### Choices the issue leaves open

These are written into the spec as the most reasonable reading. The owner can change any of them.

- **First answer stays.** If saving seems to fail but the answer was stored, the user might send a different one. The first stored answer is kept and the request succeeds, so an answer is never stored twice and the page never gets stuck. This also holds for the last word, whose first request already ended the session.
- **Sending "Don't know" again.** "Don't know" is saved when it is pressed, while the meaning is shown with "Next". If that save fails, "Next" sends the answer again, so the page needs no extra control.
- **"End Practice" with an answer not stored.** After "Got it" without a judgement, or after a failed save, the word stays unanswered and is not counted.
- **A reload starts the word afresh.** An earlier hint is forgotten too, because the issue asks for the word "from the start".
- **An ended session's address** shows its result again. It is not a list of past sessions, only what a reload of the result page shows. A session the user cannot read shows "Practice session not found".
- **The number of words to choose from** covers the whole trajectory and ignores the book filter, because choosing words by book is out of scope.
- **Wording not given in the issue:** the form's "Number of words", "Name" and "Create set"; the confirmation "Delete practice set <name>?" with "Yes, delete" and "Cancel"; and the singulars "1 translated word" and "1 hint". The creation date is shown as YYYY-MM-DD in the browser's time zone, like the dates in the word table.
- **"Readable on its colour"** is made testable as a contrast of at least 4.5:1, the usual accessibility minimum for text (WCAG AA).

## Capabilities

### New Capabilities

- `practice`: practice sets of random translated words, sessions that go through a set in random order, stored answers and results, the "Practice" section on the trajectory page and the practice page.

### Modified Capabilities

## Impact

- `app/contracts`: new contracts for practice sets, sessions, answers and results, with their limits and messages. Existing contracts are not changed.
- `app/api`: new practice routes and new migrations for sets, sessions and answers. Earlier migrations are unchanged. Deleting a trajectory also removes its practice data.
- `app/domain` or `app/api`: the random choice of a set's words and of the next word, kept separate and replaceable.
- `app/web`: the "Practice" section on the trajectory page, a new page and address for a session, and the existing translation display made usable without "Translate again".
- `infra/src/app/**`, `infra/test/**`: the practice routes behind the JWT authorizer, using only resource types the stack already has.
- `docs/brief.md`: its "Practice" and "UX process" sections differ from this change. This change does not edit the brief.
- No new npm dependency, and no added Bedrock cost, because practising makes no model call.
