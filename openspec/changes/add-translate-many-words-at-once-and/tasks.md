# Tasks

- [x] 1.1 Migration for translation runs
  - Scenarios: Runs table comes from a new migration; Database rejects a second unfinished run; Deleting a trajectory deletes its runs
  - Files: app/api/src/migrations/0009-create-translation-runs.ts, app/api/src/migrations/index.ts
  - Tests: app/api/test/translation-runs-migration.test.ts
  - Notes: one `DO` block, as in migration 0007. Earlier migration files do not change.

- [x] 1.2 Words list returns translated counts and flags
  - Finishes: I1 (`WordEntry.translated` becomes `z.boolean()`) and I2 (`WordPageResponse.translatedCount` becomes `z.number().int().nonnegative()`), together
  - Scenarios: Words response counts translated words; Translated count follows the book filter
  - Files: app/api/src/browse.ts, app/api/src/handlers/browse.ts, app/contracts/src/browse.ts
  - Tests: app/api/test/browse-translated.test.ts
  - Existing tests whose data changes first (every word entry gets `translated`, every words page gets `translatedCount`): app/web/test/TrajectoryFilters.test.tsx, app/web/test/TrajectoryPage.test.tsx, app/web/test/TrajectorySentences.test.tsx, app/web/test/TrajectoryTable.test.tsx (its local `Entry` type too), app/web/test/TrajectoryTranslate.test.tsx, app/web/test/TrajectoryTranslation.test.tsx, app/web/test/TrajectoryUpload.test.tsx
  - Notes: in `app/contracts/src/browse.ts` only the two interim fields and their "Interim form" comments change.

- [x] 1.3 Translate a word again through the translation route
  - Depends on: 1.2
  - Scenarios: Translate again replaces the stored translation; Translate again uses the newest sentences; Old translation is readable while translating again; Failed translate-again request keeps the stored translation; Request without translate again returns the stored translation; Another user's word cannot be translated again
  - Files: app/api/src/translation/store.ts, app/api/src/handlers/browse.ts
  - Tests: app/api/test/translation-again.test.ts
  - Notes: adds `replaceTranslation` and the request body to `handleBrowse`. The body stays optional there, so existing tests that pass none still compile.

- [x] 1.4 Read a trajectory's latest run, closing a stale one
  - Depends on: 1.1, 1.3
  - Scenarios: Latest run is read with its counts; Trajectory without a run reads as none; Word in the dead-letter queue counts as failed
  - Files: app/api/src/translation/runs.ts, app/api/src/handlers/browse.ts
  - Tests: app/api/test/translation-run-read.test.ts
  - Notes: `getLatestRun` with its clock parameter, and the `GET` route.

- [x] 1.5 Start a run and queue its words
  - Depends on: 1.4
  - Scenarios: Translate missing starts a run of the untranslated words; Translate all includes translated words; Missing run of the full fixture holds 640 words; Book filter limits a run to that book's words; Selected words are run whether or not they are translated; Selection of 2,000 words is accepted; Selection over 2,000 words gets 400; Start for 2,000 words answers in time; Second start while a run is unfinished gets 409; Start with no words gets 400; Another user's run gets 404; Run abandoned by a crashed worker ends
  - Files: app/api/src/translation/runs.ts, app/api/src/handlers/browse.ts
  - Tests: app/api/test/translation-run-start.test.ts
  - Notes: `startRun`, the `QueueSender` seam, the `POST` route, and the SQS client built from `TRANSLATION_QUEUE_URL`.

- [x] 1.6 Worker translates a queued word once
  - Depends on: 1.3, 1.5
  - Scenarios: Run translates every queued word; Words of a later upload are not added to a run; Redelivered finished word makes no model call; Words of a deleted trajectory are dropped; Last stored translation wins
  - Files: app/api/src/translation/worker.ts, app/api/src/handlers/translation-worker.ts
  - Tests: app/api/test/translation-worker.test.ts
  - Notes: `processRunWord` with its success path and end-of-run check, and the SQS handler with batch item failures. A failed call returns `"retry"`; counting tries comes in 1.7.

- [x] 1.7 Worker counts tries and retries throttled calls
  - Depends on: 1.6
  - Scenarios: Word failing three tries counts as failed; Word succeeding on its second try counts as translated; Throttled call is tried again later; Throttled calls do not use up the tries; Failed word without a translation stays missing
  - Files: app/api/src/translation/translate.ts, app/api/src/translation/worker.ts
  - Tests: app/api/test/translation-worker-retries.test.ts
  - Notes: `callModel` gains the `throttled` failure, which the single-word route still answers with 502. A word that does not succeed on its last delivery is marked failed.

- [x] 1.8 Queue, worker Lambda and run routes in the app stack
  - Depends on: 1.5, 1.7
  - Scenarios: Run routes require the authorizer; Stack defines the queue, dead-letter queue and worker; Worker runs at most five at once; Worker may invoke only the configured model; Only queues and the event source mapping are new resource types
  - Files: infra/src/app/translation-runs.ts, infra/src/app/api.ts, infra/src/app-stack.ts
  - Tests: infra/test/translation-runs.test.ts

- [x] 1.9 Web: Translate again button
  - Depends on: 1.2, 1.3
  - Scenarios: Translated word shows Translate again; Old translation stays shown while translating again; New translation replaces the shown one; Failed Translate again keeps the shown translation
  - Files: app/web/src/api.ts, app/web/src/Translation.tsx, app/web/src/TrajectoryPage.tsx
  - Tests: app/web/test/TranslateAgain.test.tsx
  - Notes: the page holds the translation state, so it must keep the old translation, and its sentences' meanings, while the new one is requested.

- [ ] 1.10 Web: translated counts, and Translate missing and Translate all with confirmation
  - Depends on: 1.2, 1.5, 1.9
  - Scenarios: Page shows how many words are translated; Translated word is marked for screen readers; Translate missing confirms the untranslated words; Translate all confirms the replacements; Translate missing on the full fixture confirms 640 words; Confirmed action starts the run; Cancelled confirmation starts no run; Actions follow the book filter; Refused start shows the API's message
  - Files: app/web/src/api.ts, app/web/src/TrajectoryPage.tsx
  - Tests: app/web/test/TrajectoryRunStart.test.tsx

- [ ] 1.11 Web: word selection and Translate selected
  - Depends on: 1.10
  - Scenarios: Translate selected confirms the ticked words; Selection survives paging and sorting; Changing the book clears the selection; Actions without words are disabled
  - Files: app/web/src/TrajectoryPage.tsx
  - Tests: app/web/test/TrajectoryRunSelection.test.tsx

- [ ] 1.12 Web: run progress and result
  - Depends on: 1.4, 1.9, 1.11
  - Scenarios: Progress is shown while a run runs; Progress updates without a reload; Progress is requested at most every three seconds; Actions are disabled while a run runs; Result is shown when the run ends; Result is shown after a reload; Run controls fit a phone
  - Files: app/web/src/api.ts, app/web/src/TrajectoryPage.tsx
  - Tests: app/web/test/TrajectoryRunProgress.test.tsx
