import { SendMessageBatchCommand } from "@aws-sdk/client-sqs";
import type { SendMessageBatchCommandOutput } from "@aws-sdk/client-sqs";
import { TRANSLATION_RUN_MESSAGES, TRANSLATION_RUN_STALE_MS, TranslationRun } from "@vocab/contracts";
import type { StartTranslationRunRequest, TranslationRunMessage } from "@vocab/contracts";
import type { Db } from "../db/db.ts";
import { violated } from "../trajectories.ts";

// Translation runs, the API's side (change add-translate-many-words-at-once-and).

/** The stand-in seam: `SQSClient` satisfies it, and tests pass a fake. */
export type QueueSender = { send(command: SendMessageBatchCommand): Promise<SendMessageBatchCommandOutput> };

/** SQS takes at most this many messages in one batch. */
const BATCH_MESSAGES = 10;
const MAX_BATCHES_IN_FLIGHT = 10;

type RunRow = {
  id: string;
  scope: string;
  book: string | null;
  total: number;
  translated: number | string;
  failed: number | string;
  started_ms: number | string;
  ended_ms: number | string | null;
};

function toRun(row: RunRow): TranslationRun {
  return TranslationRun.parse({
    id: row.id,
    scope: row.scope,
    book: row.book,
    total: row.total,
    translated: Number(row.translated),
    failed: Number(row.failed),
    startedAt: Number(row.started_ms),
    endedAt: row.ended_ms === null ? null : Number(row.ended_ms),
  });
}

/** Closes the trajectory's unfinished run when it last progressed before `staleBefore` (epoch milliseconds). */
async function closeStaleRun(db: Db, trajectoryId: string, staleBefore: number): Promise<void> {
  const stale = await db.query<{ id: string }>(
    `SELECT id FROM app.translation_runs
WHERE trajectory_id = :t::uuid AND ended_at IS NULL AND progressed_at < :before::timestamptz`,
    { t: trajectoryId, before: new Date(staleBefore).toISOString() },
  );
  const runId = stale[0]?.id;
  if (runId === undefined) return;
  // Both statements name the run by its id: once its words are failed it must end, even if a
  // worker's late progress commits between the two.
  await db.transaction(async (tx) => {
    await tx.query(
      "UPDATE app.translation_run_words SET state = 'failed' WHERE run_id = :r::uuid AND state = 'pending'",
      { r: runId },
    );
    await tx.query("UPDATE app.translation_runs SET ended_at = now() WHERE id = :r::uuid AND ended_at IS NULL", {
      r: runId,
    });
  });
}

/**
 * The trajectory's newest run with its counts, or undefined when it never had one. A run with no
 * progress for `TRANSLATION_RUN_STALE_MS` before `now` (epoch milliseconds) is closed first: its
 * pending words count as failed.
 */
export async function getLatestRun(
  db: Db,
  trajectoryId: string,
  now: number = Date.now(),
): Promise<TranslationRun | undefined> {
  await closeStaleRun(db, trajectoryId, now - TRANSLATION_RUN_STALE_MS);
  const rows = await db.query<RunRow>(
    `SELECT r.id, r.scope, r.book_kindle_id AS book, r.word_count AS total,
  count(*) FILTER (WHERE w.state = 'translated') AS translated,
  count(*) FILTER (WHERE w.state = 'failed') AS failed,
  (extract(epoch from r.started_at) * 1000)::bigint AS started_ms,
  (extract(epoch from r.ended_at) * 1000)::bigint AS ended_ms
FROM app.translation_runs r
LEFT JOIN app.translation_run_words w ON w.run_id = r.id
WHERE r.id = (
  SELECT id FROM app.translation_runs WHERE trajectory_id = :t::uuid ORDER BY started_at DESC, id DESC LIMIT 1
)
GROUP BY r.id`,
    { t: trajectoryId },
  );
  const row = rows[0];
  return row === undefined ? undefined : toRun(row);
}

export type StartRunResult = { run: TranslationRun } | { error: 400 | 409; message: string };

/** Thrown to roll back a run that would hold no words. */
class NoWordsError extends Error {}

/** Whether the trajectory holds every one of these distinct word ids. */
async function holdsWords(db: Db, trajectoryId: string, wordIds: readonly string[]): Promise<boolean> {
  const rows = await db.query<{ known: number }>(
    `SELECT count(*)::int AS known FROM app.trajectory_words
WHERE trajectory_id = :t::uuid AND kindle_id IN (SELECT jsonb_array_elements_text(:ids::jsonb))`,
    { t: trajectoryId, ids: JSON.stringify(wordIds) },
  );
  return rows[0]?.known === wordIds.length;
}

/** Stores the run and its words in one transaction. `wordIds` is null unless the scope is `selected`. */
function insertRun(
  db: Db,
  trajectoryId: string,
  scope: StartTranslationRunRequest["scope"],
  book: string | null,
  wordIds: readonly string[] | null,
): Promise<{ run: TranslationRun; queued: string[] }> {
  return db.transaction(async (tx) => {
    // The real word count is set below, once the words are in; the column takes no 0.
    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO app.translation_runs (trajectory_id, scope, book_kindle_id, word_count)
VALUES (:t::uuid, :scope, :book::text, 1) RETURNING id`,
      { t: trajectoryId, scope, book },
    );
    const runId = inserted[0]?.id;
    if (runId === undefined) throw new Error("The insert returned no run");
    const words = await tx.query<{ id: string }>(
      `INSERT INTO app.translation_run_words (run_id, trajectory_id, word_kindle_id, had_translation)
SELECT :r::uuid, w.trajectory_id, w.kindle_id, wt.word_kindle_id IS NOT NULL
FROM app.trajectory_words w
LEFT JOIN app.word_translations wt ON wt.trajectory_id = w.trajectory_id AND wt.word_kindle_id = w.kindle_id
WHERE w.trajectory_id = :t::uuid
  AND (:scope::text <> 'missing' OR wt.word_kindle_id IS NULL)
  AND (:book::text IS NULL OR EXISTS (
    SELECT 1 FROM app.trajectory_lookups l
    WHERE l.trajectory_id = w.trajectory_id AND l.word_kindle_id = w.kindle_id AND l.book_kindle_id = :book::text
  ))
  AND (:ids::jsonb IS NULL OR w.kindle_id IN (SELECT jsonb_array_elements_text(:ids::jsonb)))
RETURNING word_kindle_id AS id`,
      { r: runId, t: trajectoryId, scope, book, ids: wordIds === null ? null : JSON.stringify(wordIds) },
    );
    if (words.length === 0) throw new NoWordsError();
    const stored = await tx.query<RunRow>(
      `UPDATE app.translation_runs SET word_count = :count::int WHERE id = :r::uuid
RETURNING id, scope, book_kindle_id AS book, word_count AS total, 0 AS translated, 0 AS failed,
  (extract(epoch from started_at) * 1000)::bigint AS started_ms, NULL::bigint AS ended_ms`,
      { r: runId, count: words.length },
    );
    const row = stored[0];
    if (row === undefined) throw new Error("The update returned no run");
    return { run: toRun(row), queued: words.map((w) => w.id) };
  });
}

/** Queues one message per word. Throws when a batch, or any message of one, is refused. */
async function queueWords(
  queue: QueueSender,
  queueUrl: string,
  runId: string,
  wordIds: readonly string[],
): Promise<void> {
  let next = 0;
  let refused = false;
  const sendBatches = async (): Promise<void> => {
    while (!refused && next < wordIds.length) {
      const batch = wordIds.slice(next, next + BATCH_MESSAGES);
      next += BATCH_MESSAGES;
      try {
        const output = await queue.send(
          new SendMessageBatchCommand({
            QueueUrl: queueUrl,
            Entries: batch.map((wordId, i) => ({
              Id: String(i),
              MessageBody: JSON.stringify({ runId, wordId } satisfies TranslationRunMessage),
            })),
          }),
        );
        const failed = output.Failed ?? [];
        if (failed.length > 0) {
          throw new Error(`SQS refused ${String(failed.length)} messages: ${failed[0]?.Message ?? "no reason"}`);
        }
      } catch (error) {
        // The other senders stop after the batch they are on.
        refused = true;
        throw error;
      }
    }
  };
  // Every sender is waited for, so nothing is still being sent when this returns.
  const senders = await Promise.allSettled(Array.from({ length: MAX_BATCHES_IN_FLIGHT }, sendBatches));
  for (const sender of senders) if (sender.status === "rejected") throw sender.reason;
}

/**
 * Starts a run of the requested words and queues them, with no model call. When the words cannot
 * all be queued, the run is deleted and this throws; the worker drops the messages already sent,
 * as their run is gone.
 */
export async function startRun(
  db: Db,
  queue: QueueSender,
  queueUrl: string,
  trajectoryId: string,
  request: StartTranslationRunRequest,
): Promise<StartRunResult> {
  const inProgress = { error: 409, message: TRANSLATION_RUN_MESSAGES.runInProgress } as const;
  const noWords = { error: 400, message: TRANSLATION_RUN_MESSAGES.noWords } as const;

  const latest = await getLatestRun(db, trajectoryId);
  if (latest !== undefined && latest.endedAt === null) return inProgress;

  const wordIds = request.scope === "selected" ? [...new Set(request.wordIds)] : null;
  const book = request.scope === "selected" ? null : (request.book ?? null);
  if (wordIds !== null) {
    if (wordIds.length === 0) return noWords;
    if (!(await holdsWords(db, trajectoryId, wordIds))) {
      return { error: 400, message: TRANSLATION_RUN_MESSAGES.unknownWord };
    }
  }

  let started: { run: TranslationRun; queued: string[] };
  try {
    started = await insertRun(db, trajectoryId, request.scope, book, wordIds);
  } catch (error) {
    if (error instanceof NoWordsError) return noWords;
    // Another start won the race since the check above.
    if (violated(error, "translation_runs_one_unfinished_idx")) return inProgress;
    throw error;
  }

  // After the commit: a worker drops a message whose run it cannot see.
  try {
    await queueWords(queue, queueUrl, started.run.id, started.queued);
  } catch (error) {
    await db.query("DELETE FROM app.translation_runs WHERE id = :r::uuid", { r: started.run.id });
    throw error;
  }
  return { run: started.run };
}
