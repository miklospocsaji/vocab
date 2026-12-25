import { TRANSLATION_RUN_STALE_MS, TranslationRun } from "@vocab/contracts";
import type { Db } from "../db/db.ts";

// Translation runs, the API's side (change add-translate-many-words-at-once-and).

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
  if (row === undefined) return undefined;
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
