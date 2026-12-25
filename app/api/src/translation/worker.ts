import { TRANSLATION_RUN_MAX_TRIES } from "@vocab/contracts";
import type { Language, TranslationRunMessage } from "@vocab/contracts";
import type { Db } from "../db/db.ts";
import type { Translator } from "../handlers/browse.ts";
import { listSentencesToSend, replaceTranslation } from "./store.ts";
import type { TranslationRow } from "./store.ts";
import { callModel } from "./translate.ts";

// Translation runs, the worker's side (change add-translate-many-words-at-once-and).

type PendingWord = { trajectoryId: string; word: string; foreign: Language; own: Language };

/** The word when its run still waits for it; undefined when it is finished, or its run or trajectory is gone. */
async function findPendingWord(db: Db, message: TranslationRunMessage): Promise<PendingWord | undefined> {
  const rows = await db.query<{ trajectory_id: string; word: string | null; foreign: Language; own: Language }>(
    `SELECT t.id AS trajectory_id, w.word, t.foreign_language AS "foreign", t.own_language AS own
FROM app.translation_run_words rw
JOIN app.translation_runs r ON r.id = rw.run_id
JOIN app.trajectories t ON t.id = r.trajectory_id
JOIN app.trajectory_words w ON w.trajectory_id = rw.trajectory_id AND w.kindle_id = rw.word_kindle_id
WHERE rw.run_id = :r::uuid AND rw.word_kindle_id = :w::text AND rw.state = 'pending'`,
    { r: message.runId, w: message.wordId },
  );
  const row = rows[0];
  if (row === undefined) return undefined;
  return { trajectoryId: row.trajectory_id, word: row.word ?? "", foreign: row.foreign, own: row.own };
}

/**
 * Records that a word of the run was finished in this transaction, and ends the run when it was
 * the last one. Two statements: the first locks the run, so when two workers finish the last two
 * words at once, the second one's check sees the first one's word.
 */
async function recordProgress(tx: Db, runId: string, now: number | undefined): Promise<void> {
  const params = { r: runId, now: now === undefined ? null : new Date(now).toISOString() };
  await tx.query(
    "UPDATE app.translation_runs SET progressed_at = coalesce(:now::timestamptz, now()) WHERE id = :r::uuid",
    params,
  );
  await tx.query(
    `UPDATE app.translation_runs SET ended_at = coalesce(:now::timestamptz, now())
WHERE id = :r::uuid AND ended_at IS NULL AND NOT EXISTS (
  SELECT 1 FROM app.translation_run_words WHERE run_id = :r::uuid AND state = 'pending'
)`,
    params,
  );
}

/** Stores the translation and counts the word, together; does neither when the word is no longer pending. */
async function finishTranslated(
  db: Db,
  runId: string,
  translation: TranslationRow,
  now: number | undefined,
): Promise<void> {
  await db.transaction(async (tx) => {
    const moved = await tx.query(
      `UPDATE app.translation_run_words SET state = 'translated'
WHERE run_id = :r::uuid AND word_kindle_id = :w::text AND state = 'pending'
RETURNING word_kindle_id`,
      { r: runId, w: translation.wordId },
    );
    if (moved.length === 0) return;
    await replaceTranslation(tx, translation);
    await recordProgress(tx, runId, now);
  });
}

/**
 * Records a call that brought no translation; a throttled one does not count as a try. The word
 * counts as failed after its last try, and on its last delivery, or its run would not end.
 */
async function recordFailure(
  db: Db,
  message: TranslationRunMessage,
  failure: { throttled: boolean; lastDelivery: boolean },
  now: number | undefined,
): Promise<"done" | "retry"> {
  if (failure.throttled && !failure.lastDelivery) return "retry";
  return db.transaction(async (tx) => {
    const word = { r: message.runId, w: message.wordId };
    const rows = await tx.query<{ tries: number }>(
      `UPDATE app.translation_run_words SET tries = tries + :counted::int
WHERE run_id = :r::uuid AND word_kindle_id = :w::text AND state = 'pending'
RETURNING tries`,
      { ...word, counted: failure.throttled ? 0 : 1 },
    );
    const tries = rows[0]?.tries;
    // Another delivery finished the word during the call, or its run is gone.
    if (tries === undefined) return "done";
    if (tries < TRANSLATION_RUN_MAX_TRIES && !failure.lastDelivery) return "retry";
    await tx.query(
      `UPDATE app.translation_run_words SET state = 'failed'
WHERE run_id = :r::uuid AND word_kindle_id = :w::text AND state = 'pending'`,
      word,
    );
    await recordProgress(tx, message.runId, now);
    return "done";
  });
}

/**
 * Translates one queued word with at most one model call. `"retry"` asks for the message to be
 * delivered again; on the last delivery (`receiveCount` at `maxReceives`) the word is always
 * finished. `now` (epoch milliseconds) replaces the database's clock in tests.
 */
export async function processRunWord(
  db: Db,
  translator: Translator,
  message: TranslationRunMessage,
  delivery: { receiveCount: number; maxReceives: number },
  now?: number,
): Promise<"done" | "retry"> {
  const { runId, wordId } = message;
  const pending = await findPendingWord(db, message);
  if (pending === undefined) return "done";
  const { trajectoryId } = pending;

  const sent = await listSentencesToSend(db, trajectoryId, wordId);
  const result = await callModel(
    translator.client,
    translator.modelArn,
    pending.foreign,
    pending.own,
    pending.word,
    sent.map((s) => s.sentence),
  );
  if ("kind" in result) {
    const lastDelivery = delivery.receiveCount >= delivery.maxReceives;
    return recordFailure(db, message, { throttled: result.kind === "throttled", lastDelivery }, now);
  }

  const { answer, inputTokens, outputTokens } = result;
  const translation: TranslationRow = {
    trajectoryId,
    wordId,
    lemma: answer.lemma,
    meanings: answer.meanings,
    sentences: answer.sentences.map((a, i) => ({
      lookupId: sent[i]?.lookupId ?? "",
      meaning: a.meaning,
      translation: a.translation,
    })),
    modelId: translator.modelArn,
    inputTokens,
    outputTokens,
  };
  await finishTranslated(db, runId, translation, now);
  return "done";
}
