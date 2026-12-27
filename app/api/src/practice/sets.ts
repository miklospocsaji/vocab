import type { CreatePracticeSetRequest, PracticeChooser, PracticeSet } from "@vocab/contracts";
import type { Db } from "../db/db.ts";

// Practice sets (change add-practise-a-trajectory-s-words).

/** The ids of the trajectory's translated words, in byte order so a fixed chooser always gives the same set. */
export async function listTranslatedWordIds(db: Db, trajectoryId: string): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `SELECT word_kindle_id AS id FROM app.word_translations
WHERE trajectory_id = :t::uuid ORDER BY word_kindle_id COLLATE "C"`,
    { t: trajectoryId },
  );
  return rows.map((row) => row.id);
}

function defaultName(wordCount: number): string {
  return wordCount === 1 ? "1 random word" : `${String(wordCount)} random words`;
}

/**
 * Stores a set of words that `chooser` picks from the trajectory's translated words. Returns
 * undefined, and stores nothing, when the request asks for more words than are translated.
 */
export async function createPracticeSet(
  db: Db,
  trajectoryId: string,
  request: CreatePracticeSetRequest,
  chooser: PracticeChooser,
): Promise<PracticeSet | undefined> {
  const translated = await listTranslatedWordIds(db, trajectoryId);
  if (request.wordCount > translated.length) return undefined;
  const chosen = chooser.chooseSetWords(translated, request.wordCount);
  const name = request.name ?? defaultName(request.wordCount);
  return db.transaction(async (tx) => {
    const inserted = await tx.query<{ id: string; created_ms: number | string }>(
      `INSERT INTO app.practice_sets (trajectory_id, name) VALUES (:t::uuid, :name)
RETURNING id, (extract(epoch from created_at) * 1000)::bigint AS created_ms`,
      { t: trajectoryId, name },
    );
    const row = inserted[0];
    if (row === undefined) throw new Error("The insert returned no practice set");
    await tx.query(
      `INSERT INTO app.practice_set_words (set_id, trajectory_id, word_kindle_id)
SELECT :s::uuid, :t::uuid, id FROM jsonb_array_elements_text(:ids::jsonb) AS id`,
      { s: row.id, t: trajectoryId, ids: JSON.stringify(chosen) },
    );
    return {
      id: row.id,
      name,
      wordCount: chosen.length,
      createdAt: Number(row.created_ms),
      unfinishedSessionId: null,
    };
  });
}
