import type { Trajectory, TrajectoryDetailResponse } from "@vocab/contracts";
import type { Db } from "./db/db.ts";

// Browse queries (change add-browse-a-trajectory-s-words).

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
