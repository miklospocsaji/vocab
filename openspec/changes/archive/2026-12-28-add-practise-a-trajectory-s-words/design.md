# Design

## Overview

Practice data goes into five new tables: sets and their words, sessions and their ordered words, and answers. A new Lambda, without any Bedrock permission, serves the seven practice routes. The words of a set and the order of a session are picked by a small `PracticeChooser` in `app/domain`, which tests replace with a fixed one and FSRS can replace later.

A session's order is stored when it starts, so "the next word" is always the first unanswered word in that order. The practice page loads the whole session once and then sends one request per answer. It moves on only after the API has stored the answer. The database allows one answer per word of a session and one unfinished session per set. The API locks the session's row while it answers or ends it, so the last answer and the end cannot conflict.

Deleting a set only marks it as deleted. Its answers stay, linked to their session and word.

## Components

### `app/domain/src/practice/choose.ts` (new, exported from `app/domain/src/index.ts`)

- `shuffle<T>(items: readonly T[], randomInt: (max: number) => number): T[]`: a Fisher–Yates shuffle of a copy. Every order is equally likely.
- `randomPracticeChooser: PracticeChooser` (type in the contracts), using `randomInt` of `node:crypto`:
  - `chooseSetWords(wordIds, count)`: the first `count` of the shuffled ids, so each word is chosen at most once and all are equally likely.
  - `orderSessionWords(wordIds)`: all ids, shuffled.
- This is the only code that makes a random choice. The 4,000-draw scenario tests it directly.
- Options considered: `ORDER BY random()` in SQL (no seam for a fixed order or for FSRS), or a chooser in TypeScript. Chose the chooser. Reading all candidate ids is cheap: about 20 bytes each, far below the Data API's 1 MB per result.

### `app/api/src/migrations` (three new files, appended to `index.ts`)

The runner takes one statement per migration, so the files with more than one statement use a `DO` block, as 0009 does.

**`0010-create-practice-sets`**

```sql
CREATE TABLE app.practice_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trajectory_id uuid NOT NULL REFERENCES app.trajectories (id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX practice_sets_trajectory_idx ON app.practice_sets (trajectory_id);
CREATE TABLE app.practice_set_words (
  set_id uuid NOT NULL REFERENCES app.practice_sets (id) ON DELETE CASCADE,
  trajectory_id uuid NOT NULL,
  word_kindle_id text NOT NULL,
  PRIMARY KEY (set_id, word_kindle_id),
  FOREIGN KEY (trajectory_id, word_kindle_id)
    REFERENCES app.trajectory_words (trajectory_id, kindle_id) ON DELETE CASCADE
);
CREATE INDEX practice_set_words_word_idx ON app.practice_set_words (trajectory_id, word_kindle_id);
```

**`0011-create-practice-sessions`**

```sql
CREATE TABLE app.practice_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  set_id uuid NOT NULL REFERENCES app.practice_sets (id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE INDEX practice_sessions_set_idx ON app.practice_sessions (set_id);
CREATE UNIQUE INDEX practice_sessions_one_unfinished_idx
  ON app.practice_sessions (set_id) WHERE ended_at IS NULL;
CREATE TABLE app.practice_session_words (
  session_id uuid NOT NULL REFERENCES app.practice_sessions (id) ON DELETE CASCADE,
  trajectory_id uuid NOT NULL,
  word_kindle_id text NOT NULL,
  position integer NOT NULL CHECK (position > 0),
  PRIMARY KEY (session_id, word_kindle_id),
  UNIQUE (session_id, position),
  FOREIGN KEY (trajectory_id, word_kindle_id)
    REFERENCES app.trajectory_words (trajectory_id, kindle_id) ON DELETE CASCADE
);
CREATE INDEX practice_session_words_word_idx ON app.practice_session_words (trajectory_id, word_kindle_id);
```

**`0012-create-practice-answers`**

```sql
CREATE TABLE app.practice_answers (
  session_id uuid NOT NULL,
  word_kindle_id text NOT NULL,
  hint_used boolean NOT NULL,
  result text NOT NULL CHECK (result IN ('right', 'wrong', 'dont-know')),
  answer_ms bigint NOT NULL CHECK (answer_ms >= 0),
  answered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, word_kindle_id),
  FOREIGN KEY (session_id, word_kindle_id)
    REFERENCES app.practice_session_words (session_id, word_kindle_id) ON DELETE CASCADE
)
```

- The primary key rejects a second answer, and the foreign key rejects an answer for a word outside the session.
- Deleting a trajectory cascades to all five tables, deleted sets included, so `deleteTrajectory` does not change. The two `…_word_idx` indexes keep that cascade fast: without them, each deleted word would scan the whole table.
- `answer_ms` is a `bigint`, because a page left open for more than 24 days would overflow an `integer`, and that answer could then never be saved.

### `app/api/src/practice/sets.ts` (new)

- `listTranslatedWordIds(db, trajectoryId): Promise<string[]>`: the ids in `app.word_translations`, `ORDER BY word_kindle_id COLLATE "C"`, so a fixed chooser gives the same result in every run.
- `listPracticeSets(db, trajectoryId): Promise<PracticeSetListResponse>`:
  - the sets with `deleted_at IS NULL`, `ORDER BY created_at DESC, id DESC`, each with its number of words and its unfinished session's id (a left join on `ended_at IS NULL`);
  - `translatedWordCount`: `count(*)` of the trajectory's `word_translations`, with no book filter.
- `createPracticeSet(db, trajectoryId, request: CreatePracticeSetRequest, chooser): Promise<PracticeSet | undefined>`:
  - Returns undefined when `wordCount` is above the number of translated words. The handler then answers 400 `notEnoughWords`.
  - Otherwise it stores the set and its chosen words in one transaction. The ids go in as one JSON parameter through `jsonb_array_elements_text`, as in `runs.ts`.
  - The name is `request.name`, or "<n> random words" ("1 random word").
  - Nothing ever updates `practice_set_words`, so the words cannot change. Translations are replaced but never removed one by one, so a chosen word keeps having one.
- `deletePracticeSet(db, trajectoryId, setId): Promise<boolean>`: `UPDATE … SET deleted_at = now() WHERE id = … AND trajectory_id = … AND deleted_at IS NULL RETURNING id`. False means 404.

### `app/api/src/practice/sessions.ts` (new)

Every statement that finds a session joins its set and requires the path's `trajectory_id` and `deleted_at IS NULL`. So a session of another trajectory or of a deleted set is not found.

- `startSession(db, trajectoryId, setId, chooser): Promise<{ session: PracticeSession; created: boolean } | undefined>`, in one transaction:
  1. Lock the set's row (`SELECT … FOR UPDATE`). No row means undefined (404).
  2. If the set has an unfinished session, return it with `created: false` (200).
  3. Otherwise read the set's words (ordered by id, `COLLATE "C"`), call `chooser.orderSessionWords`, and insert the session and its words. The positions come from `jsonb_array_elements_text(:ids::jsonb) WITH ORDINALITY`. Return it with `created: true` (201).

  The lock makes the second of two simultaneous starts wait and then find the first one's session. The partial unique index is the safety net.
- `getSession(db, trajectoryId, sessionId): Promise<PracticeSession | undefined>`: the session, then one query for its words by `position`. That query joins `trajectory_words`, `word_translations` (lemma and meanings only) and the answers, plus a `LEFT JOIN LATERAL` for the sentence:
  - `usage ~ '\S'`, `ORDER BY looked_up_at DESC NULLS LAST, kindle_id DESC LIMIT 1`. This is the same order as `listSentencesToSend`, and tabs and line breaks count as blank too.
- `readState(db, sessionId): Promise<PracticeSessionState>`: the end time and the counts from one SQL aggregate (`count(*) FILTER …`). The session, answer and end responses all use it, so a result is counted in one place.
- `answerWord(db, trajectoryId, sessionId, request: AnswerPracticeWordRequest): Promise<AnswerPracticeWordResponse | "session-not-found" | "word-not-in-session" | "ended">`, in one transaction:
  1. Lock the session's row (`FOR UPDATE OF s`). No row: `"session-not-found"` (404).
  2. The word is not in `practice_session_words`: `"word-not-in-session"` (400).
  3. The word already has an answer: return that answer unchanged (200), even when the session has ended.
  4. The session has ended: `"ended"` (409).
  5. Insert the answer. If no word is left without one, set the session's `ended_at = now()`.
- `endSession(db, trajectoryId, sessionId): Promise<PracticeSessionState | undefined>`: locks the session's row, then sets `ended_at = coalesce(ended_at, now())`, so ending twice keeps the first end time.

None of these functions takes a translator, and none imports `app/api/src/translation`.

### `app/api/src/handlers/practice.ts` (new)

`handlePractice(db, caller: { sub }, request: { routeKey; id?; setId?; sessionId?; body? }, chooser: PracticeChooser = randomPracticeChooser)`, with the same response helpers and `handler` wrapper as `browse.ts`.

| route | success | refusals |
| --- | --- | --- |
| `GET /trajectories/{id}/practice-sets` | 200 `PracticeSetListResponse` | 404 |
| `POST /trajectories/{id}/practice-sets` | 201 `PracticeSet` | 400, 404 |
| `DELETE /trajectories/{id}/practice-sets/{setId}` | 204, no body | 404 |
| `POST /trajectories/{id}/practice-sets/{setId}/sessions` | 201 or 200 `PracticeSession` | 404 |
| `GET /trajectories/{id}/practice-sessions/{sessionId}` | 200 `PracticeSession` | 404 |
| `POST /trajectories/{id}/practice-sessions/{sessionId}/answers` | 200 `AnswerPracticeWordResponse` | 400, 404, 409 |
| `POST /trajectories/{id}/practice-sessions/{sessionId}/end` | 200 `PracticeSessionState` | 404 |

- `getOwnTrajectory` runs first on every route. An id that is not a UUID gets 404 without a query, as in `browse.ts`.
- 404 comes before 400: when an answer's body is invalid, the handler first checks with `getSession` that the session can be read. The extra query runs only for invalid bodies.
- An invalid create body answers its first issue's message. An invalid answer body answers `invalidAnswer`.
- Every success body is parsed with its contract before it is sent.

### `infra/src/app/api.ts`

- A new `PracticeFunction` (`nodeFunction`, entry `app/api/src/handlers/practice.ts`): the database environment and grant, and a 30-second timeout so it outlasts a paused database. It gets no model ARN, no Bedrock permission and no queue.
- The seven routes use its integration and the default JWT authorizer. The function, role, policy, log group, integration, route and permission types are all in the template already.
- Options considered: adding the routes to the Browse Lambda (one function fewer, but practice would run with permission to call the model), or a new Lambda. Chose a new Lambda, so the infrastructure also guarantees that practising never calls the model.

### `app/web`: shared code

- `api.ts`:
  - `listPracticeSets`, `createPracticeSet`, `deletePracticeSet`, `startPracticeSession`, `getPracticeSession`, `answerPracticeWord` and `endPracticeSession`, on the existing `call`.
  - The failed `ApiResult` gets an optional `status`, which `call` sets, so the page can tell a 404 from other failures.
  - `call` takes an optional time limit, implemented with an `AbortController` and `setTimeout`. Answering and ending pass 35 s, just above the API's 30 s, so a lost connection becomes a failure the user can retry.
- `dates.ts`: `formatDate` and `formatDateTime`, moved out of `TrajectoryPage.tsx` unchanged.
- `Translation.tsx`: a new exported `TranslationMeanings({ word, translation: Pick<WordTranslation, "lemma" | "meanings"> })` holds the existing arrow line and numbered list. `TranslationPanel` renders it, followed by "Translate again". The practice page renders only `TranslationMeanings`.

### `app/web/src/PracticeSection.tsx` (new), in `TrajectoryPage.tsx`

- `PracticeSection({ trajectoryId, refreshKey })` is shown after the upload whenever the trajectory is loaded, also when it has no words. It has the heading "Practice".
- **Loading:** it reads the sets when it opens and when `refreshKey` changes, and keeps the old list on screen meanwhile.
  - `TrajectoryPage` raises `refreshKey` on its existing `refresh` (an upload, or the end of a run) and when "Translate" gives a word its first translation. The book filter is not part of the key or the request.
  - A failed load shows its message as plain text, without `role="alert"`. The fields stay disabled until the number of translated words is known.
- **Form** (`noValidate`, so the API's messages show instead of browser bubbles):
  - "Number of words" (`type="number"`), "Name" and "Create set", with "<n> translated words" or "1 translated word". With 0 it says "Translate some words first." and everything is disabled.
  - An empty number or name field is left out of the request. A name of only spaces is sent, and the API refuses it.
  - A refusal shows the API's message. "Create set" is disabled while a request runs.
- **List:** name, "<n> words" ("1 word"), creation date (`formatDate`), "Practise" or "Continue", and "Delete".
  - After a 201 or 204 the section adds or removes the set at once and then reads the list again. An older answer still on its way is ignored.
  - "Practise" starts a session and opens `/trajectories/<id>/practice/<sessionId>`. A failure shows its message at the set.
  - "Continue" opens the address of `unfinishedSessionId` without a start request, so it can never start a new session.
  - "Delete" opens a `role="group"` in the page, "Delete practice set <name>?" with "Yes, delete" and "Cancel". Only "Yes, delete" sends the request.
- Names wrap anywhere, fields have `maxWidth: 100%`, and fields and buttons are at least 44 px high.

### `app/web/src/PracticePage.tsx` (new), route `/trajectories/:id/practice/:sessionId` in `App.tsx`

A signed-out visitor gets the same sign-in screen as on the trajectory page. `TrajectoryRoute` takes the page to show as a child, so both routes share it.

- **Loading:** one `GET` of the session, also after "Practise" and after a reload, so there is one way in. Status 404 shows "Practice session not found". Any other failure shows its message.
- **What is shown:** `nextWordIndex(words)`, a function of its own, returns the first word without an answer. If `endedAt` is set or no word is left, the page shows the result. Otherwise it shows that word, with "<index + 1> of <n>" and "End Practice".
- **`PracticeWord`** is keyed by the word's id, so each word starts with fresh state. `phase` decides what is on screen:

  | phase | shown | buttons |
  | --- | --- | --- |
  | `asking` | the word, and the sentence once "Hint" was pressed | "Got it", "Hint" (only with a sentence, and until pressed), "Don't know" |
  | `judging` | word, sentence if hinted, meaning | "I was right", "I was wrong" |
  | `dont-know` | word, sentence if hinted, meaning | "Next" |

- **Time:** an effect stores `performance.now()` when the word is shown. "Got it" and "Don't know" store the rounded difference, which every later try sends again. `performance.now()` is used because, unlike `Date.now()`, it does not jump when the device's clock changes.
- **Saving:** `save` is `idle`, `saving`, `failed` or `stored`.
  - "I was right" and "I was wrong" send the answer. Once it is stored, the next word shows.
  - "Don't know" sends it at once. "Next" is disabled while saving, goes on once stored, and sends the same answer again after a failure. After that try succeeds, the page goes on without a second press.
  - While saving, the answer buttons and "End Practice" are disabled, so an answer on its way is never overtaken by the end.
  - A failure shows "Saving failed. Try again." (`role="alert"`) and enables the buttons.
  - The page takes over the stored answer and the session state from the response, not what it sent. A last "Don't know" keeps its meaning on screen until "Next", although the session has already ended.
- **"End Practice"** posts to `/end` and shows the result from the response. A failure shows the same "Saving failed. Try again.", and the button can be pressed again.
- **Result:** "<a> of <n> words: <r> right, <w> wrong, <d> don't know, <h> hints" ("1 hint" for one), from the API's counts, and a link to `/trajectories/<id>`.
- **Colours**, set in one constant, each with a contrast above 4.5:1: "Got it" white on `#166534`, "Hint" `#1a1a1a` on `#facc15`, "Don't know" white on `#b91c1c`. The other buttons are dark on light. Buttons wrap and are at least 44 px high. The word and the sentence use `overflowWrap: "anywhere"`.
- The hint, the phase and the time live only in this component. A reload therefore starts the word afresh, and closing the page ends nothing.

### Tests

- `app/domain/test`: the shuffle and the 4,000 draws.
- `app/api/test`: the migrations, functions and handler on PGlite, with a fixed `PracticeChooser` where the order matters. "Practising never calls the model" goes through the real handler and checks that the Bedrock client is never called.
- `infra/test`: the routes, the authorizer, the resource types compared with a fixed list of today's, and no Bedrock permission on `PracticeFunction`.
- `app/web/test`: both components, with fake timers for the time. The phone scenarios check inline styles, as the existing ones do.
- Existing web tests that open the trajectory page answer unknown addresses with a health body. The section then shows a load message, which is not an alert, so they keep passing.

## Contracts

- **New `app/contracts/src/practice.ts`**:
  - requests: `CreatePracticeSetRequest`, `AnswerPracticeWordRequest`;
  - responses: `PracticeSet`, `PracticeSetListResponse`, `PracticeSession`, `AnswerPracticeWordResponse`, `PracticeSessionState`;
  - parts: `PracticeSetName`, `PracticeSessionWord`, `PracticeTranslation`, `PracticeAnswer`, `PracticeAnswerResult`, `PracticeResult`;
  - limits and messages: `PRACTICE_SET_MAX_WORDS`, `PRACTICE_SET_NAME_MAX`, `PRACTICE_ANSWER_RESULTS`, `PRACTICE_MESSAGES`;
  - the type `PracticeChooser`.
- **`app/contracts/src/index.ts`**: exports them. No existing contract changes.
- `PracticeTranslation` holds only the lemma and the meanings. Options considered: the whole `WordTranslation`, or this part of it. Chose the part: the page never shows the sentence links, and up to 100 words travel in one response.
- The answer and end responses hold the session's state, so the page shows the result without another request.

### Interim forms

None.

## Decisions that need an ADR

1. **How practice history is stored, and what deleting a set does.**
   - Options for deleting:
     - (a) mark the set as deleted and hide it in every query;
     - (b) delete the set and its sessions, and first make the answers independent of them;
     - (c) copy the answers to a history table when a set is deleted.
   - Chose (a). The spec wants each stored answer to keep its session and word, and (a) keeps both with no copying. The cost is that every query must exclude deleted sets, so all session queries share one condition.
   - The answers table has one row per word and session, written once and never changed. It is the raw data FSRS will read.
2. **Words are chosen at random behind a replaceable chooser, and a session's order is fixed when it starts.**
   - This departs from the brief's FSRS rule by the owner's decision, so it should be recorded.
   - Options for the order: choose each next word when it is needed, or store the whole order at the start. Chose to store it, because the spec fixes it at the start, and "Continue" and a reload then need no further choice.
   - When FSRS comes, it replaces `PracticeChooser`.

## Risks

- **A query that forgets `deleted_at` or the trajectory** would show another user's or a deleted session. All session functions use the same join, and the 404 scenarios cover every route, also with another user's ids under the caller's own trajectory.
- **An answer whose response is lost** is stored, but the page reports a failure. Sending it again returns the stored answer, so the page always gets on.
- **The session was ended in another tab:** answering then gets 409 and shows "Saving failed. Try again.", as the spec asks for every failure. "End Practice" still works and shows the result, so the page is not stuck.
- **A slow first answer after a database pause** can take up to 30 s with the buttons disabled. Reading the session usually wakes the database first.
- **Lambda concurrency:** the account has 10 concurrent Lambdas. Practising uses one short call per answer. During a translation run the API has fewer left, and a refused call shows the retry message.
- **Large session responses:** 100 words with five meanings each are estimated at a few hundred kilobytes at most, below the Data API's 1 MB per result.
- **A word translated again during a session** shows its new meaning after a reload. The set's words and the session's order do not change.

## Open questions

None.
