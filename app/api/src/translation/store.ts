import { TRANSLATION_MAX_SENTENCES, WordTranslation } from "@vocab/contracts";
import type { SentenceMeaning, TranslationMeaning } from "@vocab/contracts";
import type { Db } from "../db/db.ts";

export async function findWord(db: Db, trajectoryId: string, wordId: string): Promise<{ word: string | null } | undefined> {
  const rows = await db.query<{ word: string | null }>(
    "SELECT word FROM app.trajectory_words WHERE trajectory_id = :t::uuid AND kindle_id = :w::text",
    { t: trajectoryId, w: wordId },
  );
  return rows[0] === undefined ? undefined : { word: rows[0].word };
}

/** Newest first, at most ten; sentence n of the answer belongs to lookup n. */
export async function listSentencesToSend(
  db: Db,
  trajectoryId: string,
  wordId: string,
): Promise<{ lookupId: string; sentence: string }[]> {
  const rows = await db.query<{ id: string; usage: string }>(
    `SELECT kindle_id AS id, usage FROM app.trajectory_lookups
WHERE trajectory_id = :t::uuid AND word_kindle_id = :w::text AND usage IS NOT NULL AND btrim(usage) <> ''
ORDER BY looked_up_at DESC NULLS LAST, kindle_id DESC
LIMIT ${String(TRANSLATION_MAX_SENTENCES)}`,
    { t: trajectoryId, w: wordId },
  );
  return rows.map((r) => ({ lookupId: r.id, sentence: r.usage }));
}

type StoredRow = {
  lemma: string;
  meanings: string;
  sentences: string;
  created_ms: number | string;
};

const COLUMNS = `lemma, meanings::text AS meanings, sentences::text AS sentences,
  (extract(epoch from created_at) * 1000)::bigint AS created_ms`;

function toTranslation(wordId: string, row: StoredRow): WordTranslation {
  return WordTranslation.parse({
    wordId,
    lemma: row.lemma,
    meanings: JSON.parse(row.meanings) as unknown,
    sentences: JSON.parse(row.sentences) as unknown,
    createdAt: Number(row.created_ms),
  });
}

export async function getTranslation(db: Db, trajectoryId: string, wordId: string): Promise<WordTranslation | undefined> {
  const rows = await db.query<StoredRow>(
    `SELECT ${COLUMNS} FROM app.word_translations WHERE trajectory_id = :t::uuid AND word_kindle_id = :w::text`,
    { t: trajectoryId, w: wordId },
  );
  return rows[0] === undefined ? undefined : toTranslation(wordId, rows[0]);
}

export type TranslationRow = {
  trajectoryId: string;
  wordId: string;
  lemma: string;
  meanings: TranslationMeaning[];
  sentences: SentenceMeaning[];
  modelId: string;
  inputTokens: number;
  outputTokens: number;
};

/** Undefined when another request stored first. */
export async function insertTranslation(db: Db, row: TranslationRow): Promise<WordTranslation | undefined> {
  const rows = await db.query<StoredRow>(
    `INSERT INTO app.word_translations
  (trajectory_id, word_kindle_id, lemma, meanings, sentences, model_id, input_tokens, output_tokens)
VALUES (:t::uuid, :w::text, :lemma::text, :meanings::jsonb, :sentences::jsonb, :model::text, :inTokens::int, :outTokens::int)
ON CONFLICT (trajectory_id, word_kindle_id) DO NOTHING
RETURNING ${COLUMNS}`,
    {
      t: row.trajectoryId,
      w: row.wordId,
      lemma: row.lemma,
      meanings: JSON.stringify(row.meanings),
      sentences: JSON.stringify(row.sentences),
      model: row.modelId,
      inTokens: row.inputTokens,
      outTokens: row.outputTokens,
    },
  );
  return rows[0] === undefined ? undefined : toTranslation(row.wordId, rows[0]);
}
