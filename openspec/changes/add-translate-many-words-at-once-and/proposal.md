# Proposal

## Why

A single word can be translated on request (#58), but one upload brings hundreds of words, and translating them one at a time is not practical. Users need to translate many words in the background: the missing ones, all of them, or a selection. They also need to translate a word again, for example after a later upload added sentences. The brief's enrichment pipeline puts this work behind a queue and a worker so the read path stays fast. The account's model and Lambda limits must be respected.

## What Changes

- New **translation runs** (enrichment): `POST /trajectories/{id}/translation-run` starts a run of the caller's words: "missing" (no translation), "all", or a list of at most 2,000 selected word ids. "Missing" and "all" follow an optional book filter across all pages. The request only records the run and queues its words; it answers 409 while another run of that trajectory is unfinished, and 400 when there is no word to translate. `GET` on the same path reads the latest run with its counts. Another user's trajectory gets 404.
- A new migration stores runs and their words. The words are fixed at start. At most one unfinished run per trajectory. Deleting a trajectory deletes its runs. There is still at most one translation per trajectory word.
- A new **worker Lambda**, fed by a new SQS queue (with a dead-letter queue) through an event source mapping, translates each queued word. It reuses #58's prompt, sentence selection, answer checks, model call (20 s timeout, model ARN from SSM) and storage unchanged. A word is tried at most 3 times, then counts as failed. A throttled call is tried again later. A redelivered word that is already done makes no model call and is never counted twice. Words lost to the dead-letter queue or left by a crashed worker count as failed, so every run ends. Words of a deleted trajectory are dropped with no model call.
- At most 5 model calls run at once per environment: the event source mapping allows at most 5 concurrent invocations, because the account allows 100 model requests a minute and 10 concurrent Lambdas, shared by `test` and `prod`.
- **Translate again** (enrichment): the existing `POST …/words/{wordId}/translation` gets an explicit request to translate again. It replaces the stored translation completely, using the word's 10 newest sentences at that time. The old translation stays until the new one is stored, and is unchanged if the new one fails. Without that request the route still returns the stored translation, as in #58. Runs replace translations the same way.
- `GET /trajectories/{id}/words` (trajectories) also returns how many of the matching words have a translation, and whether each word has one. This is a contract change.
- The **trajectory page** (trajectories) gets:
  - "Translate missing", "Translate all" and "Translate selected", with a checkbox on each row. The selection survives paging and sorting, and changing the book clears it.
  - A confirmation in the page with the number of words and of translations that will be replaced.
  - Progress ("Translating: 120 of 640, 2 failed"), refreshed without a reload no more often than every 3 seconds, and the last run's result ("638 translated, 2 failed").
  - "<n> of <total> words translated", and a translated marker on each row that a screen reader can read.
  - A "Translate again" button on an opened, translated word.
  - Everything fits a 390 × 844 touch screen.
- Infrastructure: the only new AWS resource types are `AWS::SQS::Queue` and `AWS::Lambda::EventSourceMapping`. There is no queue policy. The worker's role may invoke only the configured model ARN. No new dependency (`@aws-sdk/client-sqs` is already in `app/api`).
- Out of scope:
  - starting a run automatically after an upload (the brief's S3 → SQS trigger)
  - stopping a run
  - keeping, comparing or editing earlier translations
  - dictionary example sentences and practice
  - changing the prompt or the model
  - the brief's 15 minutes for 2,000 words, which needs higher account limits

### Reasons for the scoping

- The runs, the queue, the worker and the API routes belong to `enrichment`, and the page controls, progress and the word list's translation status belong to `trajectories`. The issue says so, and this matches where #58 and the browse feature put their requirements.
- The change holds at most 10 deltas, so related behaviour shares one requirement: duplicate delivery, crashes, the dead-letter queue and deleted trajectories are in one "every word counts once and every run ends" requirement. The scenarios keep each case testable.
- "Translate again" is ADDED rather than a MODIFIED version of the existing single-word requirements. It adds behaviour, and the existing scenarios (the stored translation is returned, no "Translate" button on a translated word) stay true.
- Owner decisions (revision 1), written into the specs:
  - The API paths (`/trajectories/{id}/translation-run`, translate-again on the existing translation route) and the confirmation wording ("Words to translate: <n>. Translations to replace: <m>.") are accepted.
  - "At most every 3 seconds" means the page sends no more than one run request every 3 seconds.
  - A run's done count is translated plus failed words.
  - A run with no progress for 15 minutes counts as ended: its unfinished words count as failed.
  - A throttled call does not count as one of a word's 3 tries.
  - A selection holds at most 2,000 words; more gets 400.
  - When two new translations of a word race (a translate-again request and a run), the last one stored wins.
  - The brief is updated to match this change; starting a run automatically after an upload stays out of scope.
- Complexity is **large**: it touches two capabilities, adds infrastructure (a queue, a dead-letter queue, a worker Lambda and an event source mapping), changes contracts and adds a migration.

## Capabilities

### New Capabilities

### Modified Capabilities

- `enrichment`: translation runs (storage, start and read routes, queueing), the worker with retries, duplicate handling and guaranteed ending, translating a word again, and the queue and worker in the app stack.
- `trajectories`: the word list's translation counts and markers, the run actions with selection and confirmation, run progress and result, and the "Translate again" button on the trajectory page.

## Impact

- `app/contracts`: new run contracts (start request, run response). The words-page contract gets a translated count and a per-word flag. The translation request accepts a translate-again option.
- `app/api`: new run routes, a new worker handler, a new migration for runs (earlier migrations unchanged), translate-again in the translation route, the translated status in the words query, and deletion of runs with their trajectory. Tests use stand-ins for the Bedrock and SQS clients.
- `app/web`: the trajectory page's run actions, checkboxes, confirmation, progress polling, result, translated count and markers, and the "Translate again" button.
- `infra/src/app-stack.ts`, `infra/src/app/**`, `infra/test/**`:
  - the queue, the dead-letter queue, the worker Lambda and the event source mapping (maximum concurrency 5)
  - the worker gets the model ARN from SSM and permission to invoke only that ARN
  - the API Lambda gets permission to send to the queue
  - the new run routes go behind the JWT authorizer
- AWS: about 5 concurrent Lambdas and 5 concurrent model calls per environment while a run runs. This uses the shared account limits and adds Bedrock cost per word translated.
- `docs/brief.md`: at the owner's request, the "Enrichment pipeline" section is updated to describe runs started by hand from the trajectory page, to state that starting a run automatically after an upload remains out of scope, and to note that 15 minutes for 2,000 words needs higher account limits. This is outside the issue's list of paths; the owner asked for it.
- No new npm dependency.
