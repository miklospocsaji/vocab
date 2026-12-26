# Design

## Overview

A run is two database tables: the run, and one row per word with that word's state (`pending`, `translated`, `failed`) and its tries. `POST /trajectories/{id}/translation-run` runs on the existing Browse Lambda. It inserts the run and its words with one `INSERT … SELECT`, then sends one SQS message per word in batches of 10, and answers 201. It makes no model call.

A new worker Lambda reads the queue through an event source mapping (batch size 1, maximum concurrency 5). For each message it makes at most one model call, reusing #58's `listSentencesToSend`, `callModel` and the answer checks. It then moves the word's state with a conditional update, in one transaction with the stored translation. Retries go through SQS: the worker reports a failed try as a batch item failure, so SQS delivers the message again after the visibility timeout. The try count is kept in the database, so throttled calls are not counted.

Every run ends in one of three ways:
- the last word's transition ends it;
- a message on its last delivery that does not succeed marks its word failed;
- a run with no progress for 15 minutes is closed on read. This covers crashes and words that reached the dead-letter queue.

"Translate again" uses a new upsert, `replaceTranslation`, which the worker uses too. The word list gets a translated count and a per-word flag. The web page builds its confirmations from those numbers and polls the run every 3 seconds, one request at a time.

## Components

### `app/api/src/migrations`

The runner runs each migration as one `Db.query` call (`migrate.ts`: "One SQL statement"), so the new storage is **one new migration file**, `0009-create-translation-runs`, whose `sql` is a single `DO $migration$ BEGIN … END $migration$` block, as in migration 0007. It is appended to `migrations/index.ts`; earlier files do not change. This matches the spec's "a new migration" exactly (owner decision, revision 1).

The block runs three statements in order:

- the runs table:
  ```sql
  CREATE TABLE app.translation_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trajectory_id uuid NOT NULL REFERENCES app.trajectories (id) ON DELETE CASCADE,
    scope text NOT NULL CHECK (scope IN ('missing', 'all', 'selected')),
    book_kindle_id text,
    word_count integer NOT NULL CHECK (word_count > 0),
    started_at timestamptz NOT NULL DEFAULT now(),
    progressed_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz
  );
  ```
- the database's "at most one unfinished run per trajectory":
  ```sql
  CREATE UNIQUE INDEX translation_runs_one_unfinished_idx
    ON app.translation_runs (trajectory_id) WHERE ended_at IS NULL;
  ```
  The earlier design used an inline `EXCLUDE USING btree` constraint only to avoid a separate statement. With a `DO` block that reason is gone, and a partial unique index is the plainer, more familiar form of the same rule (and also indexes the "unfinished run of this trajectory" lookup). A violation is SQLSTATE `23505`.
- the run words table:
  ```sql
  CREATE TABLE app.translation_run_words (
    run_id uuid NOT NULL REFERENCES app.translation_runs (id) ON DELETE CASCADE,
    trajectory_id uuid NOT NULL,
    word_kindle_id text NOT NULL,
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'translated', 'failed')),
    tries smallint NOT NULL DEFAULT 0,
    had_translation boolean NOT NULL,
    PRIMARY KEY (run_id, word_kindle_id),
    FOREIGN KEY (trajectory_id, word_kindle_id)
      REFERENCES app.trajectory_words (trajectory_id, kindle_id) ON DELETE CASCADE
  );
  ```
  The primary key makes a word count once per run. Deleting a trajectory cascades through both foreign keys, so it deletes runs and run words. `app.word_translations` does not change, and its primary key keeps "at most one translation per word". `had_translation` is recorded for logs and tests only; the API does not return it.

### `app/api/src/browse.ts` (words query)

- `countWords(db, trajectoryId, book)` becomes `countWords(...) → { total, translated }`. A second aggregate counts the matching words that have an `app.word_translations` row (`count(wt.word_kindle_id)` over a `LEFT JOIN`), with the same book filter.
- `listWords` adds `translated: boolean` per row (`wt.word_kindle_id IS NOT NULL`, from the same left join). Sorting and paging do not change.
- The handler answers `WordPageResponse` with `translatedCount`.
- Once these return both fields, the contract gets its final form, with both required (I1 and I2 under "Interim forms").

### `app/api/src/translation/translate.ts`

- `TranslateFailure` gains `{ kind: "throttled" }`. `callModel` returns it when the thrown error's `name` is `ThrottlingException`. The prompt, checks, timeout and request do not change.
- The single-word route maps `throttled` to 502 `TRANSLATION_MESSAGES.failed`, exactly as before, because #58 treated every refused call as failed.
- Without this, the worker could not tell a throttle from a failure. It is the smallest change to the shared call.

### `app/api/src/translation/store.ts`

- `insertTranslation` is unchanged and still used by the plain POST. Its "simultaneous requests" behaviour stays.
- New: `replaceTranslation(db, row: TranslationRow): Promise<WordTranslation>`. It runs `INSERT … ON CONFLICT (trajectory_id, word_kindle_id) DO UPDATE SET lemma, meanings, sentences, model_id, input_tokens, output_tokens, created_at = now() RETURNING …`.
  - It is one statement, so the old row is readable until the new one commits.
  - It is called only after `callModel` succeeds, so a failed call leaves the old row untouched.
  - The last commit wins.

### `app/api/src/translation/runs.ts` (new; API side)

- `type QueueSender = { send(command: SendMessageBatchCommand): Promise<SendMessageBatchCommandOutput> }`. This is the stand-in seam: `SQSClient` satisfies it.
- `getLatestRun(db, trajectoryId, now = Date.now()): Promise<TranslationRun | undefined>`:
  1. In a transaction, close a stale run: `UPDATE translation_run_words SET state = 'failed' WHERE state = 'pending' AND run_id = (the unfinished run whose progressed_at < now - TRANSLATION_RUN_STALE_MS)`, then set that run's `ended_at = now()`.
  2. Read the newest run by `started_at`, with `count(*) FILTER (WHERE state = …)` for translated and failed.

  `now` can be passed so tests can move the clock.
- `startRun(db, queue, queueUrl, trajectoryId, request: StartTranslationRunRequest): Promise<{ run: TranslationRun } | { error: 400 | 409; message: string }>`:
  1. `getLatestRun`. If it is unfinished, answer 409.
  2. For `selected`: dedupe the ids. If the list is empty, answer 400 `noWords`. If any id is not a word of the trajectory (`SELECT count(*) … WHERE kindle_id IN (SELECT jsonb_array_elements_text(:ids::jsonb))`), answer 400 `unknownWord`.
  3. In a transaction:
     - insert the run;
     - insert its words with one `INSERT INTO translation_run_words SELECT …` from `trajectory_words`, filtered by scope and book (`missing`: no translation row; book: an `EXISTS` on `trajectory_lookups.book_kindle_id`) and recording `had_translation`;
     - if the insert added 0 rows, throw so the transaction rolls back, and answer 400 `noWords`;
     - set `word_count`.

     If the partial unique index `translation_runs_one_unfinished_idx` is violated (another start raced), answer 409.
  4. After the commit, send `TranslationRunMessage`s with `SendMessageBatchCommand`, 10 per call, at most 10 calls in flight. 2,000 words take 200 small calls, well inside 30 s.
  5. If any batch fails, or returns `Failed` entries, delete the run (the cascade removes its words) and answer 500. Messages already sent are then dropped by the worker, because their run word no longer exists.
- Book filter semantics are those of the words route: words with at least one lookup in that book. The proposal's 271 words for "Project Hail Mary" equals the words route's total.

### `app/api/src/handlers/browse.ts`

- The request passed to `handleBrowse` gains `body: string | undefined`. The `handler` decodes `event.body`, which may be base64. `handleBrowse` gains an optional `queue?: { sender: QueueSender; url: string }`, built once per container from `TRANSLATION_QUEUE_URL`.
- `POST /trajectories/{id}/translation-run`:
  - Parse the body with `StartTranslationRunRequest`. An invalid body gets 400 with the first issue's message, which gives `tooManySelected` for 2,001 ids.
  - Then `startRun`. Success answers 201 `TranslationRunResponse`.
- `GET /trajectories/{id}/translation-run`: answers 200 `{ run: getLatestRun(...) ?? null }`.
- Ownership: the existing `getOwnTrajectory` check runs first, so another user's trajectory or an unknown id gets 404 before anything else. No run is created and nothing is queued.
- `POST …/translation`: parse the optional body with `TranslateWordRequest`. An empty body is `{}`, and an invalid one gets 400.
  - Without `again: true`, the path is unchanged.
  - With it, skip the "stored → return" shortcut, call the model, and store with `replaceTranslation`.
  - Failures answer 502 or 504 as before.

### `app/api/src/translation/worker.ts` (new) and `app/api/src/handlers/translation-worker.ts` (new)

- `processRunWord(db, translator, message: TranslationRunMessage, delivery: { receiveCount: number; maxReceives: number }, now?): Promise<"done" | "retry">`:
  1. Load the run word joined with its run and trajectory. If there is no row, or its state is not `pending`, return `"done"` with no model call. This covers deleted trajectories, deleted runs, redeliveries and words already closed by the stale rule.
  2. Load the sentences (`listSentencesToSend`) and call `callModel` once.
  3. On success, in one transaction:
     - `UPDATE translation_run_words SET state = 'translated' WHERE … AND state = 'pending' RETURNING 1`;
     - only if a row came back, call `replaceTranslation`;
     - touch the run's `progressed_at`, and end the run when no word is `pending`.

     Return `"done"`.
  4. On `throttled`: if this is the last delivery (`receiveCount >= maxReceives`), mark the word failed and return `"done"`. Otherwise return `"retry"`, without counting a try.
  5. On `failed` or `timeout`: `UPDATE … SET tries = tries + 1 WHERE state = 'pending' RETURNING tries`. If `tries >= TRANSLATION_RUN_MAX_TRIES` or this is the last delivery, set `failed`, end the run if it was the last pending word, and return `"done"`. Otherwise return `"retry"`.
- Each failure transition also touches `progressed_at` and runs the end check. All state changes are conditional on `state = 'pending'`, so a word never counts twice.
- `handler(event: SQSEvent): Promise<SQSBatchResponse>`:
  - Parse each record's body with `TranslationRunMessage`. An invalid body is logged and dropped.
  - Pass `ApproximateReceiveCount` and `MAX_RECEIVES` from the environment.
  - Return `{ batchItemFailures: [{ itemIdentifier }] }` for `"retry"`.
  - A thrown error, such as a database outage, is also reported as a batch item failure, so the message is delivered again. It counts no try.
- Environment: the Data API settings, `TRANSLATION_MODEL_ARN` and `MAX_RECEIVES`.

### `infra/src/app/translation-runs.ts` (new), wired in `infra/src/app/api.ts` / `app-stack.ts`

- `DeadLetterQueue`: an `sqs.Queue` with 14 days' retention.
- `Queue`: an `sqs.Queue` with a visibility timeout of 90 s (at least the worker's timeout), `deadLetterQueue: { queue: dlq, maxReceiveCount: MAX_RECEIVES }`, `MAX_RECEIVES = 10`, and SQS-managed encryption.
  - `MAX_RECEIVES = 10` leaves room for 3 tries plus throttled deliveries. The 6-call scenario fits.
  - SQS-managed encryption means no KMS key resource.
- `TranslationWorkerFunction`: `nodeFunction` with entry `app/api/src/handlers/translation-worker.ts` and a timeout of 60 s (above 20 s).
  - Its environment holds the database settings, `TRANSLATION_MODEL_ARN` from `StringParameter.valueForStringParameter(parameters.translationModelArn(env))`, and `MAX_RECEIVES`.
  - `database.grant(worker)`.
  - `addToRolePolicy({ actions: ["bedrock:InvokeModel"], resources: [modelArn] })`, with no wildcard.
- `worker.addEventSource(new SqsEventSource(queue, { batchSize: 1, maxConcurrency: 5, reportBatchItemFailures: true }))`. This creates one `AWS::Lambda::EventSourceMapping`, and the queue grant goes on the worker's role.
- The Browse Lambda gets `queue.grantSendMessages(browse)` and `TRANSLATION_QUEUE_URL`. The new routes `GET` and `POST /trajectories/{id}/translation-run` use the Browse integration and the default JWT authorizer.
- Resource-based queue policies are not used, because grants go on the IAM roles. The new resource types are only `AWS::SQS::Queue` (×2) and `AWS::Lambda::EventSourceMapping`. The Lambda, role, policy and log group types already exist.

### `app/web`

- `api.ts`:
  - `getTranslationRun(id)` and `startTranslationRun(id, body: StartTranslationRunRequest)`, parsing `TranslationRunResponse`. Refusals surface the API's `message`.
  - `translateWord(id, wordId, { again })` sends `{ again: true }` when asked.
- `TrajectoryPage.tsx`:
  - **Selection**: `Map<wordId, boolean /* translated */>` in component state. It is not in the address, so it survives page and sort changes (same component) and is cleared in the book-change handler. Each row gets a labelled checkbox ("Select <word>").
  - **Counts**: "<translatedCount> of <total> words translated", and a row marker `<span aria-label="Translated">✓</span>` when `translated`.
  - **Actions**:

    | Action | Words to translate | Translations to replace | Disabled when |
    |---|---|---|---|
    | Translate missing | `total − translatedCount` | 0 | that is 0, or a run is unfinished |
    | Translate all | `total` | `translatedCount` | `total` is 0, or a run is unfinished |
    | Translate selected | `selection.size` | translated ticks | `selection.size` is 0, or a run is unfinished |

  - **Confirmation**: an inline panel (`role="group"`, not `window.confirm`) with "Words to translate: <n>. Translations to replace: <m>.", "Start" and "Cancel". "Start" sends one `startTranslationRun` with the scope and the chosen book (omitted for `selected`). A refusal shows its message.
  - **Run status**:
    - `getTranslationRun` is called on load.
    - While the run is unfinished, the page shows "Translating: <translated+failed> of <total>, <failed> failed" and schedules the next request with `setTimeout(TRANSLATION_RUN_POLL_MS)` only after the previous answer. So no two requests are less than 3 s apart, and none overlap.
    - When it changes from unfinished to ended, the page shows "<translated> translated, <failed> failed" and refetches the words page and the trajectory detail.
    - An ended run loaded on reload shows the result line.
  - Browsing, upload and single-word translation are not blocked by a run.
- `Translation.tsx`: a translated word shows "Translate again". It shares the "Translate" button's state machine: "Translating…" and disabled while running, one request, and "Translation failed. Try again." on error. The old translation stays rendered until the new one arrives.
- Layout: the actions wrap (`flex-wrap`), checkboxes and buttons are at least 44 px tall, and the table keeps its existing narrow layout.

### Tests (where the scenarios land)

- `app/api/test`: PGlite with stand-ins for `ConverseClient` and `QueueSender`.
  - The 2,000-word start is timed against the stand-in.
  - Worker scenarios call `processRunWord` with chosen `receiveCount` values.
  - "Dead-letter queue" and "crashed worker" use the stale rule with a moved clock.
- `infra/test`: template assertions for the queues, the redrive, the ESM `MaximumConcurrency: 5`, the worker policy, the routes and the resource-type diff.
- `app/web/test`: polling with fake timers.

## Contracts

- **New `app/contracts/src/translation-runs.ts`**:
  - schemas: `StartTranslationRunRequest` (a discriminated union on `scope`, with `wordIds` at most 2,000), `TranslationRun`, `TranslationRunResponse` and `TranslationRunMessage` (the queue body);
  - enum: `TranslationRunScope`;
  - constants: `TRANSLATION_RUN_MAX_SELECTED`, `TRANSLATION_RUN_MAX_TRIES`, `TRANSLATION_RUN_STALE_MS`, `TRANSLATION_RUN_POLL_MS` and `TRANSLATION_RUN_MESSAGES`.
- **`app/contracts/src/browse.ts`**: `WordEntry` gains `translated`, and `WordPageResponse` gains `translatedCount`. The spec requires both fields on every response, so their final form is required, which is **a breaking change** to the word-page contract. The owner accepted this and any further breaking contract changes this feature needs (revision 1): the API and the web app change and deploy together. Until the task that finishes them, both fields are optional: see "Interim forms".
- **`app/contracts/src/enrichment.ts`**: new `TranslateWordRequest` (`{ again?: boolean }`). This is additive: existing shapes don't change.
- **`app/contracts/src/index.ts`**: exports the new names.

### Interim forms

| id | file | interim form | final form | waits for |
| --- | --- | --- | --- | --- |
| I1 | `app/contracts/src/browse.ts` | `WordEntry.translated` is `z.boolean().optional()` | `WordEntry.translated` is `z.boolean()` | `listWords` in `app/api/src/browse.ts` returns it, and the word entries in the web tests listed below hold it |
| I2 | `app/contracts/src/browse.ts` | `WordPageResponse.translatedCount` is `z.number().int().nonnegative().optional()` | `WordPageResponse.translatedCount` is `z.number().int().nonnegative()` | `countWords` and the words route in `app/api/src/handlers/browse.ts` return it, and the words pages in the web tests listed below hold it |

- The web tests that build word entries and words pages are, in `app/web/test/`: `TrajectoryFilters.test.tsx`, `TrajectoryPage.test.tsx`, `TrajectorySentences.test.tsx`, `TrajectoryTable.test.tsx` (its local `Entry` type too), `TrajectoryTranslate.test.tsx`, `TrajectoryTranslation.test.tsx` and `TrajectoryUpload.test.tsx`. `app/api/test/browse-words.test.ts` parses the route's own answers, so it needs no new data.
- The fields may be optional only until the task that finishes them (owner decision). One task finishes both: it makes the API return them, adds them to the test data above, and writes the final forms in `browse.ts`, together. It comes before the web page reads the fields, so the page never needs a fallback for a missing value.
- Options considered: required at once (the existing API code and tests fail on the design's commit); a second response schema beside the old one (two shapes for one route, and more to remove later); optional fields first. Chose optional fields, the smallest step that keeps existing code and tests working.
- Every other contract change is in its final form: `translation-runs.ts` is new, and nothing existing reads `TranslateWordRequest`.

## Decisions that need an ADR

1. **Background translation runs: SQS with database-tracked state.**
   - Options considered:
     - (a) SQS only, retrying with `maxReceiveCount`;
     - (b) SQS for delivery, and the database for each word's state and tries;
     - (c) Step Functions or a long-running Lambda.
   - Chose (b). The receive count can't tell throttles from failures, and (a) can't give idempotency or the run counts. Option (c) adds resource types the issue forbids.
   - Batch size is 1, so one invocation makes one model call, and maximum concurrency 5 is the model concurrency.
2. **How every run ends without a sweeper resource.**
   - Options considered:
     - (a) a second event source mapping from the dead-letter queue to the worker, marking words failed;
     - (b) a scheduled sweeper (an EventBridge rule, which is a new resource type and not allowed);
     - (c) the worker marks the word failed on its last delivery, and a run with no progress for 15 minutes is closed when it is read (`GET` or `POST`).
   - Chose (c). Option (a) would add Lambda concurrency beyond the 5 per environment. The account has 10 concurrent Lambdas shared by `test` and `prod`.
   - The cost: a message that reaches the dead-letter queue only through a crash on its last delivery counts as failed after the 15-minute stall, not at once. The dead-letter queue keeps it for diagnosis. The owner accepted this cost (revision 1), so there is no event source mapping on the dead-letter queue.
3. **Translate again replaces the translation in place with an upsert.** Options: delete then insert, or upsert. The upsert keeps the old row visible until the new one commits, and gives "last stored wins" with no locking. Earlier translations are not kept (out of scope).

## Risks

- **Account limits**: 5 worker Lambdas per environment, with `test` and `prod` running at once, use all 10 concurrent Lambdas and starve the API. Runs are started by hand, and the owner will avoid running bulk translations in `test` and `prod` at the same time (accepted, revision 1). Lambda throttles on the event source mapping are retried by the service and don't count a try.
- **Model rate**: 5 concurrent calls of about 5–15 s each stay under 100 requests a minute. Throttles are retried after the 90 s visibility timeout. A word throttled on all 10 deliveries counts as failed, and "Translate missing" can retry it.
- **Start partly queued**: if a batch send fails, the run is deleted and the API answers 500. Stray messages find no run word and are dropped with no model call.
- **Concurrent duplicate delivery** of a pending word could make two model calls. The conditional update still counts it once and stores one translation. This is rare: SQS duplicates are uncommon, and the spec only forbids calls for finished words.
- **Stale rule closes a slow but live run**: it applies only after 15 minutes without a single word finishing. With 5 workers, that means the worker or the queue is down. A late finish of a word already marked failed is ignored, because of the `state = 'pending'` condition.
- **Breaking `WordEntry` and `WordPageResponse` shapes** (accepted by the owner): the API and the web app ship together from one commit, so the risk is only stale test data, which `pnpm check` catches once the final forms are written.
- **An interim form left behind**: an optional field would hide an API that stops returning it. I1 and I2 name their final forms in the table above and in `browse.ts`, and one task finishes both.
- **One `DO` block migration**: an error in any of its three statements fails the whole migration, and the runner's transaction leaves no partial tables, as with 0007.
- **2,000 ids in a selection**: they are passed as one JSON array parameter, within the Data API's request size limit.

## Open questions

None.
