import {
  WORDS_PAGE_SIZE,
  type Trajectory,
  type TrajectoryDetailResponse,
  type WordEntry,
  type WordLookup,
  type WordSort,
  type WordsQuery,
} from "@vocab/contracts";
import type { Db } from "./db/db.ts";

// Browse queries (change add-browse-a-trajectory-s-words).

// Fixed ORDER BY clauses, chosen by sort name and never built from input. Text compares in byte
// order so PGlite and Aurora agree.
const ORDER: Record<WordSort, string> = {
  last: `a.last_at DESC NULLS LAST, w.kindle_id COLLATE "C"`,
  lookups: `a.lookups DESC, a.last_at DESC NULLS LAST, w.kindle_id COLLATE "C"`,
  az: `w.sort_word COLLATE "C" NULLS LAST, w.word COLLATE "C", w.kindle_id COLLATE "C"`,
};

/** The number of words matching the book filter, and how many of them have a stored translation. */
export async function countWords(
  db: Db,
  trajectoryId: string,
  bookId: string | null,
): Promise<{ total: number; translated: number }> {
  const rows = await db.query<{ total: number; translated: number }>(
    `SELECT count(*)::int AS total, count(wt.word_kindle_id)::int AS translated
FROM (
  SELECT DISTINCT word_kindle_id
  FROM app.trajectory_lookups
  WHERE trajectory_id = :t::uuid AND (:book::text IS NULL OR book_kindle_id = :book::text)
) w
LEFT JOIN app.word_translations wt ON wt.trajectory_id = :t::uuid AND wt.word_kindle_id = w.word_kindle_id`,
    { t: trajectoryId, book: bookId },
  );
  return { total: rows[0]?.total ?? 0, translated: rows[0]?.translated ?? 0 };
}

export async function listWords(db: Db, trajectoryId: string, query: WordsQuery): Promise<WordEntry[]> {
  const rows = await db.query<{
    id: string;
    word: string | null;
    stem: string | null;
    lookups: number;
    last_at: number | string | null;
    last_book_title: string | null;
    other_books: number;
    translated: boolean;
  }>(
    `WITH l AS (
  SELECT kindle_id, word_kindle_id, book_kindle_id, looked_up_at
  FROM app.trajectory_lookups
  WHERE trajectory_id = :t::uuid AND (:book::text IS NULL OR book_kindle_id = :book::text)
), agg AS (
  SELECT word_kindle_id, count(*)::int AS lookups, max(looked_up_at) AS last_at,
    (count(DISTINCT book_kindle_id) - 1)::int AS other_books
  FROM l GROUP BY word_kindle_id
), last AS (
  SELECT DISTINCT ON (word_kindle_id) word_kindle_id, book_kindle_id
  FROM l ORDER BY word_kindle_id, looked_up_at DESC NULLS LAST, kindle_id DESC
)
SELECT w.kindle_id AS id, w.word, w.stem, a.lookups, a.last_at, b.title AS last_book_title, a.other_books,
  wt.word_kindle_id IS NOT NULL AS translated
FROM agg a
JOIN last s ON s.word_kindle_id = a.word_kindle_id
JOIN app.trajectory_words w ON w.trajectory_id = :t::uuid AND w.kindle_id = a.word_kindle_id
LEFT JOIN app.trajectory_books b ON b.trajectory_id = :t::uuid AND b.kindle_id = s.book_kindle_id
LEFT JOIN app.word_translations wt ON wt.trajectory_id = :t::uuid AND wt.word_kindle_id = a.word_kindle_id
ORDER BY ${ORDER[query.sort]}
LIMIT ${String(WORDS_PAGE_SIZE)} OFFSET (:page::int - 1) * ${String(WORDS_PAGE_SIZE)}`,
    { t: trajectoryId, book: query.book ?? null, page: query.page },
  );
  return rows.map((r) => ({
    id: r.id,
    word: r.word,
    stem: r.stem,
    lookupCount: r.lookups,
    lastLookedUpAt: r.last_at === null ? null : Number(r.last_at),
    lastBookTitle: r.last_book_title,
    otherBookCount: r.other_books,
    translated: r.translated,
  }));
}

export async function listWordLookups(
  db: Db,
  trajectoryId: string,
  wordId: string,
  bookId: string | null,
): Promise<WordLookup[] | undefined> {
  const known = await db.query<{ kindle_id: string }>(
    "SELECT kindle_id FROM app.trajectory_words WHERE trajectory_id = :t::uuid AND kindle_id = :w::text",
    { t: trajectoryId, w: wordId },
  );
  if (known.length === 0) return undefined;
  const rows = await db.query<{
    id: string;
    usage: string | null;
    title: string | null;
    at: number | string | null;
  }>(
    `SELECT l.kindle_id AS id, l.usage, b.title, l.looked_up_at AS at
FROM app.trajectory_lookups l
LEFT JOIN app.trajectory_books b ON b.trajectory_id = l.trajectory_id AND b.kindle_id = l.book_kindle_id
WHERE l.trajectory_id = :t::uuid AND l.word_kindle_id = :w::text
  AND (:book::text IS NULL OR l.book_kindle_id = :book::text)
ORDER BY l.looked_up_at DESC NULLS LAST, l.kindle_id DESC`,
    { t: trajectoryId, w: wordId, book: bookId },
  );
  return rows.map((r) => ({
    id: r.id,
    sentence: r.usage,
    bookTitle: r.title,
    lookedUpAt: r.at === null ? null : Number(r.at),
  }));
}

export async function getTrajectoryDetail(db: Db, trajectory: Trajectory): Promise<TrajectoryDetailResponse> {
  const counts = await db.query<{ books: number; words: number; lookups: number }>(
    `SELECT count(DISTINCT book_kindle_id)::int AS books,
  count(DISTINCT word_kindle_id)::int AS words,
  count(*)::int AS lookups
FROM app.trajectory_lookups WHERE trajectory_id = :id::uuid`,
    { id: trajectory.id },
  );
  const books = await db.query<{ id: string; title: string | null; word_count: number }>(
    `SELECT b.kindle_id AS id, b.title, coalesce(c.words, 0)::int AS word_count
FROM app.trajectory_books b
LEFT JOIN (
  SELECT book_kindle_id, count(DISTINCT word_kindle_id) AS words
  FROM app.trajectory_lookups WHERE trajectory_id = :id::uuid GROUP BY book_kindle_id
) c ON c.book_kindle_id = b.kindle_id
WHERE b.trajectory_id = :id::uuid
ORDER BY b.title, b.kindle_id`,
    { id: trajectory.id },
  );
  const row = counts[0];
  return {
    trajectory,
    bookCount: row?.books ?? 0,
    wordCount: row?.words ?? 0,
    lookupCount: row?.lookups ?? 0,
    books: books.map((b) => ({ id: b.id, title: b.title, wordCount: b.word_count })),
  };
}
