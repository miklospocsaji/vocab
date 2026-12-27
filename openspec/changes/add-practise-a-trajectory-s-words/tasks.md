# Tasks

- [x] 1.1 Migrations for practice sets, sessions and answers
  - Scenarios: Practice tables come from new migrations; Database rejects a second answer for a word of a session; Database rejects a second unfinished session of a set; Deleting a trajectory deletes its practice data
  - Files: app/api/src/migrations/0010-create-practice-sets.ts, app/api/src/migrations/0011-create-practice-sessions.ts, app/api/src/migrations/0012-create-practice-answers.ts, app/api/src/migrations/index.ts
  - Tests: app/api/test/practice-migration.test.ts
  - Notes: 0010 and 0011 each use one `DO` block, as 0009 does. Earlier migration files and `deleteTrajectory` do not change.

- [x] 1.2 Random practice chooser in the domain package
  - Scenarios: Every translated word is equally likely
  - Files: app/domain/src/practice/choose.ts, app/domain/src/index.ts
  - Tests: app/domain/test/practice-choose.test.ts
  - Notes: `shuffle` and `randomPracticeChooser`. The only code that makes a random choice.

- [x] 1.3 Create a practice set
  - Depends on: 1.1, 1.2
  - Scenarios: Set of all translated words holds each word once; Only translated words are chosen; More words than are translated is refused; Set of 100 words is the largest; Number that is not a whole number of at least 1 is refused; Set without a name is named after its size; Practice set name is trimmed; Blank or too long set name is refused; Later uploads and translations leave a set unchanged
  - Files: app/api/src/practice/sets.ts, app/api/src/handlers/practice.ts
  - Tests: app/api/test/practice-create.test.ts
  - Notes: `listTranslatedWordIds`, `createPracticeSet`, and `handlePractice` with its `handler` wrapper and the `POST` sets route. Tests read the stored sets and words directly from the database.

- [x] 1.4 List practice sets
  - Depends on: 1.3
  - Scenarios: Two sets may have the same name; Sets are listed newest first; Trajectory without sets lists none; Listed set names its unfinished session
  - Files: app/api/src/practice/sets.ts, app/api/src/handlers/practice.ts
  - Tests: app/api/test/practice-list.test.ts
  - Notes: `listPracticeSets` leaves out deleted sets. Tests insert sessions directly.

- [x] 1.5 Start and read a practice session
  - Depends on: 1.4
  - Scenarios: Started session holds every word once; Session follows the random order it was given; New session has its own order; Starting again returns the unfinished session; Simultaneous starts give one session; Session gives the newest sentence that is not blank; Word without a sentence has none in the session
  - Files: app/api/src/practice/sessions.ts, app/api/src/handlers/practice.ts
  - Tests: app/api/test/practice-session.test.ts
  - Notes: `startSession`, `getSession` and `readState`, with the shared condition on the trajectory and `deleted_at`. Tests insert answers and end a session directly in the database.

- [x] 1.6 Store answers and end a session with its last one
  - Depends on: 1.5
  - Scenarios: Answer is stored with its details; Same answer sent twice is stored once; Different second answer keeps the first; Last answer sent again after the session ended; Answer for a word outside the session is refused; Invalid answer is refused; Answer after the end is refused; Last answer ends the session; Result counts every kind of answer; Practising never calls the model
  - Files: app/api/src/practice/sessions.ts, app/api/src/handlers/practice.ts
  - Tests: app/api/test/practice-answers.test.ts
  - Notes: `answerWord`. An invalid body gets 404 before 400 when the session cannot be read. Tests end a session early directly in the database.

- [x] 1.7 End a practice session early
  - Depends on: 1.6
  - Scenarios: Ending early leaves words unanswered; Ending twice keeps the first end time; Starting after the end gives a new session; Another user's session gets 404
  - Files: app/api/src/practice/sessions.ts, app/api/src/handlers/practice.ts
  - Tests: app/api/test/practice-end.test.ts
  - Notes: `endSession` and the `/end` route.

- [x] 1.8 Delete a practice set, and 404 on every route for what the caller cannot reach
  - Depends on: 1.7
  - Scenarios: Deleted set is gone but its answers are kept; Another user's practice sets get 404; Another user's ids under the caller's own trajectory get 404; Unknown practice ids get 404; Deleted set cannot be practised
  - Files: app/api/src/practice/sets.ts, app/api/src/practice/sessions.ts, app/api/src/handlers/practice.ts
  - Tests: app/api/test/practice-delete.test.ts
  - Notes: `deletePracticeSet` marks the set as deleted. `sessions.ts` changes only if a query misses the shared condition.

- [ ] 1.9 Practice Lambda and routes in the app stack
  - Depends on: 1.8
  - Scenarios: Practice routes require the authorizer; Practice adds no new resource type
  - Files: infra/src/app/api.ts
  - Tests: infra/test/practice-routes.test.ts
  - Notes: `PracticeFunction` with a 30-second timeout and the database grant only. The tests also check that it has no Bedrock permission.

- [ ] 1.10 Web: practice page shows one word with its hint and meaning
  - Scenarios: Practice page of an unreadable session shows not found; Word is shown alone with its buttons; Button colours come with readable text; Hint shows the newest sentence; Word without a sentence has no Hint; Got it asks whether the thought was right; Don't know shows the meaning and Next; Meaning is shown as on the trajectory page; Shown sentence stays with the meaning
  - Files: app/web/src/PracticePage.tsx, app/web/src/App.tsx, app/web/src/Translation.tsx, app/web/src/api.ts
  - Tests: app/web/test/PracticePage.test.tsx
  - Notes: the route with the shared sign-in screen, `getPracticeSession`, the `status` of a failed `ApiResult`, `TranslationMeanings` and `nextWordIndex`. Sending answers comes in 1.11, and "End Practice" and the result in 1.12.

- [ ] 1.11 Web: practice page times and saves each answer
  - Depends on: 1.10
  - Scenarios: Judged answer moves to the next word; Don't know is sent before Next; Time stops at Got it and includes the hint; Page waits until the answer is stored; Failed save can be sent again; Failed Don't know is sent again with Next; Reload starts the unanswered word afresh
  - Files: app/web/src/PracticePage.tsx, app/web/src/api.ts
  - Tests: app/web/test/PracticeAnswers.test.tsx
  - Notes: `answerPracticeWord` with the 35-second time limit in `call`. "End Practice" is disabled while saving.

- [ ] 1.12 Web: End Practice and the session's result
  - Depends on: 1.11
  - Scenarios: Last word shows the result; End Practice shows the result so far; Hint of an unanswered word is not counted; Ended session's page shows its result; Practice page fits a phone
  - Files: app/web/src/PracticePage.tsx, app/web/src/api.ts
  - Tests: app/web/test/PracticeResult.test.tsx
  - Notes: `endPracticeSession` with the 35-second time limit. A last "Don't know" keeps its meaning on screen until "Next".

- [ ] 1.13 Web: Practice section with the form on the trajectory page
  - Depends on: 1.12
  - Scenarios: Form is disabled without translated words; Form says how many words there are to choose from; Number of words to choose from ignores the book filter; Form follows new translations without a reload; Too many words shows a message
  - Files: app/web/src/PracticeSection.tsx, app/web/src/TrajectoryPage.tsx, app/web/src/api.ts
  - Tests: app/web/test/PracticeSectionForm.test.tsx
  - Notes: `listPracticeSets`, `createPracticeSet` and `refreshKey`, which also rises when "Translate" gives a word its first translation. A failed load shows its message without `role="alert"`, so existing trajectory page tests keep passing. The list of sets comes in 1.14.

- [ ] 1.14 Web: list of sets with Practise, Continue and Delete
  - Depends on: 1.13
  - Scenarios: Created set appears first in the list; Practise opens a session on its own page; Unfinished session shows Continue; Closed page leaves the session unfinished; Delete asks for confirmation in the page; Confirmed delete removes the set; Cancelled delete keeps the set; Practice section fits a phone
  - Files: app/web/src/PracticeSection.tsx, app/web/src/TrajectoryPage.tsx, app/web/src/dates.ts, app/web/src/api.ts
  - Tests: app/web/test/PracticeSectionSets.test.tsx
  - Notes: `startPracticeSession` and `deletePracticeSet`. `formatDate` and `formatDateTime` move from `TrajectoryPage.tsx` to `dates.ts` unchanged. An older list answer still on its way is ignored after a create or delete.
