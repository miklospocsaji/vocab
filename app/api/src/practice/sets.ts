import type {
  CreatePracticeSetRequest,
  PracticeChooser,
  PracticeSet,
  PracticeSetListResponse,
} from "@vocab/contracts";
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

/** The trajectory's sets, newest first and without deleted ones, and how many words there are to choose from. */
export async function listPracticeSets(db: Db, trajectoryId: string): Promise<PracticeSetListResponse> {
  // The join adds no rows: a set has at most one unfinished session (a unique index).
  const sets = await db.query<{
    id: string;
    name: string;
    word_count: number | string;
    created_ms: number | string;
    unfinished_session_id: string | null;
  }>(
    `SELECT s.id, s.name,
  (SELECT count(*) FROM app.practice_set_words w WHERE w.set_id = s.id) AS word_count,
  (extract(epoch from s.created_at) * 1000)::bigint AS created_ms,
  u.id AS unfinished_session_id
FROM app.practice_sets s
LEFT JOIN app.practice_sessions u ON u.set_id = s.id AND u.ended_at IS NULL
WHERE s.trajectory_id = :t::uuid AND s.deleted_at IS NULL
ORDER BY s.created_at DESC, s.id DESC`,
    { t: trajectoryId },
  );
  const translated = await db.query<{ n: number | string }>(
    "SELECT count(*) AS n FROM app.word_translations WHERE trajectory_id = :t::uuid",
    { t: trajectoryId },
  );
  return {
    sets: sets.map((row) => ({
      id: row.id,
      name: row.name,
      wordCount: Number(row.word_count),
      createdAt: Number(row.created_ms),
      unfinishedSessionId: row.unfinished_session_id,
    })),
    translatedWordCount: Number(translated[0]?.n ?? 0),
  };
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

/**
 * Marks the set as deleted, which hides it and its sessions from every route and keeps its answers.
 * False when the trajectory has no such set.
 */
export async function deletePracticeSet(db: Db, trajectoryId: string, setId: string): Promise<boolean> {
  const rows = await db.query<{ id: string }>(
    `UPDATE app.practice_sets SET deleted_at = now()
WHERE id = :p::uuid AND trajectory_id = :t::uuid AND deleted_at IS NULL RETURNING id`,
    { p: setId, t: trajectoryId },
  );
  return rows.length > 0;
}
