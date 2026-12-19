import type { Trajectory, VocabSelection } from "@vocab/contracts";
import type { Db } from "./db/db.ts";

const BATCH_ROWS = 500;

export async function findOwnTrajectory(
  db: Db,
  sub: string,
  id: string,
): Promise<{ id: string; foreignLanguage: string } | undefined> {
  const rows = await db.query<{ id: string; foreign_language: string }>(
    "SELECT t.id, t.foreign_language FROM app.trajectories t JOIN app.users u ON u.id = t.user_id WHERE t.id = :id::uuid AND u.sub = :sub",
    { id, sub },
  );
  const row = rows[0];
  return row === undefined ? undefined : { id: row.id, foreignLanguage: row.foreign_language };
}

export async function getOwnTrajectory(db: Db, sub: string, id: string): Promise<Trajectory | undefined> {
  const rows = await db.query<{
    id: string;
    name: string;
    foreign_language: Trajectory["foreignLanguage"];
    own_language: Trajectory["ownLanguage"];
    created_at: string;
  }>(
    `SELECT t.id, t.name, t.foreign_language, t.own_language,
  to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at
FROM app.trajectories t JOIN app.users u ON u.id = t.user_id WHERE t.id = :id::uuid AND u.sub = :sub`,
    { id, sub },
  );
  const row = rows[0];
  if (row === undefined) return undefined;
  return {
    id: row.id,
    name: row.name,
    foreignLanguage: row.foreign_language,
    ownLanguage: row.own_language,
    createdAt: row.created_at,
  };
}

async function insertBatches(
  tx: Db,
  trajectoryId: string,
  items: readonly object[],
  sql: string,
): Promise<number> {
  let added = 0;
  for (let i = 0; i < items.length; i += BATCH_ROWS) {
    const rows = JSON.stringify(items.slice(i, i + BATCH_ROWS));
    const result = await tx.query<{ added: number }>(sql, { trajectoryId, rows });
    added += result[0]?.added ?? 0;
  }
  return added;
}

const BOOKS_SQL = `WITH added AS (
  INSERT INTO app.trajectory_books (trajectory_id, kindle_id, title, authors, language)
  SELECT :trajectoryId::uuid, r.id, r.title, r.authors, r.language
  FROM jsonb_to_recordset(:rows::jsonb) AS r(id text, title text, authors text, language text)
  ON CONFLICT (trajectory_id, kindle_id) DO NOTHING
  RETURNING 1)
SELECT count(*)::int AS added FROM added`;

const WORDS_SQL = `WITH added AS (
  INSERT INTO app.trajectory_words (trajectory_id, kindle_id, word, stem, language)
  SELECT :trajectoryId::uuid, r.id, r.word, r.stem, r.language
  FROM jsonb_to_recordset(:rows::jsonb) AS r(id text, word text, stem text, language text)
  ON CONFLICT (trajectory_id, kindle_id) DO NOTHING
  RETURNING 1)
SELECT count(*)::int AS added FROM added`;

const LOOKUPS_SQL = `WITH added AS (
  INSERT INTO app.trajectory_lookups (trajectory_id, kindle_id, word_kindle_id, book_kindle_id, usage, looked_up_at)
  SELECT :trajectoryId::uuid, r.id, r.word_id, r.book_id, r.usage, r.ts
  FROM jsonb_to_recordset(:rows::jsonb) AS r(id text, word_id text, book_id text, usage text, ts bigint)
  ON CONFLICT (trajectory_id, kindle_id) DO NOTHING
  RETURNING 1)
SELECT count(*)::int AS added FROM added`;

export function storeUpload(
  db: Db,
  trajectoryId: string,
  selection: VocabSelection,
): Promise<{ booksAdded: number; wordsAdded: number; lookupsAdded: number }> {
  return db.transaction(async (tx) => {
    const booksAdded = await insertBatches(tx, trajectoryId, selection.books, BOOKS_SQL);
    const wordsAdded = await insertBatches(tx, trajectoryId, selection.words, WORDS_SQL);
    const lookupsAdded = await insertBatches(
      tx,
      trajectoryId,
      selection.lookups.map((l) => ({
        id: l.id,
        word_id: l.wordId,
        book_id: l.bookId,
        usage: l.usage,
        ts: l.timestamp,
      })),
      LOOKUPS_SQL,
    );
    return { booksAdded, wordsAdded, lookupsAdded };
  });
}
