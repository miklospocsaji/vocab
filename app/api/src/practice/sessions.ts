import { PracticeTranslation } from "@vocab/contracts";
import type {
  PracticeAnswerResult,
  PracticeChooser,
  PracticeSession,
  PracticeSessionState,
  PracticeSessionWord,
} from "@vocab/contracts";
import type { Db } from "../db/db.ts";

// Practice sessions (change add-practise-a-trajectory-s-words).

// Every statement that finds a session uses this, so a session of another trajectory or of a
// deleted set is never found.
const FROM_READABLE_SESSION = `FROM app.practice_sessions s
JOIN app.practice_sets p ON p.id = s.set_id
WHERE s.id = :s::uuid AND p.trajectory_id = :t::uuid AND p.deleted_at IS NULL`;

/**
 * Starts a session of the set in the order `chooser` gives, or returns the set's unfinished one
 * with `created: false`. Undefined when the trajectory has no such set.
 */
export async function startSession(
  db: Db,
  trajectoryId: string,
  setId: string,
  chooser: PracticeChooser,
): Promise<{ session: PracticeSession; created: boolean } | undefined> {
  return db.transaction(async (tx) => {
    // The lock makes a simultaneous start wait here, and then find this one's session.
    const sets = await tx.query<{ id: string }>(
      `SELECT id FROM app.practice_sets
WHERE id = :p::uuid AND trajectory_id = :t::uuid AND deleted_at IS NULL FOR UPDATE`,
      { p: setId, t: trajectoryId },
    );
    if (sets.length === 0) return undefined;
    const unfinished = await tx.query<{ id: string }>(
      "SELECT id FROM app.practice_sessions WHERE set_id = :p::uuid AND ended_at IS NULL",
      { p: setId },
    );
    const created = unfinished[0] === undefined;
    const sessionId = unfinished[0]?.id ?? (await insertSession(tx, trajectoryId, setId, chooser));
    const session = await getSession(tx, trajectoryId, sessionId);
    if (session === undefined) throw new Error("The started practice session cannot be read");
    return { session, created };
  });
}

/** Stores a new session and its words in the order `chooser` gives, and returns its id. */
async function insertSession(tx: Db, trajectoryId: string, setId: string, chooser: PracticeChooser): Promise<string> {
  // In byte order, so a fixed chooser always gives the same session.
  const words = await tx.query<{ id: string }>(
    `SELECT word_kindle_id AS id FROM app.practice_set_words
WHERE set_id = :p::uuid ORDER BY word_kindle_id COLLATE "C"`,
    { p: setId },
  );
  const order = chooser.orderSessionWords(words.map((row) => row.id));
  const inserted = await tx.query<{ id: string }>(
    "INSERT INTO app.practice_sessions (set_id) VALUES (:p::uuid) RETURNING id",
    { p: setId },
  );
  const sessionId = inserted[0]?.id;
  if (sessionId === undefined) throw new Error("The insert returned no practice session");
  await tx.query(
    `INSERT INTO app.practice_session_words (session_id, trajectory_id, word_kindle_id, position)
SELECT :s::uuid, :t::uuid, o.id, o.n::int
FROM jsonb_array_elements_text(:ids::jsonb) WITH ORDINALITY AS o(id, n)`,
    { s: sessionId, t: trajectoryId, ids: JSON.stringify(order) },
  );
  return sessionId;
}

/** The session with its words in their order, or undefined when the trajectory has no such session. */
export async function getSession(db: Db, trajectoryId: string, sessionId: string): Promise<PracticeSession | undefined> {
  const sessions = await db.query<{ id: string; set_id: string; started_ms: number | string }>(
    `SELECT s.id, s.set_id, (extract(epoch from s.started_at) * 1000)::bigint AS started_ms
${FROM_READABLE_SESSION}`,
    { s: sessionId, t: trajectoryId },
  );
  const row = sessions[0];
  if (row === undefined) return undefined;
  const words = await listSessionWords(db, sessionId);
  const { endedAt, result } = await readState(db, sessionId);
  return { id: row.id, setId: row.set_id, startedAt: Number(row.started_ms), endedAt, words, result };
}

type SessionWordRow = {
  id: string;
  word: string | null;
  lemma: string;
  meanings: string;
  sentence: string | null;
  hint_used: boolean | null;
  result: PracticeAnswerResult | null;
  answer_ms: number | string | null;
  answered_ms: number | string | null;
};

async function listSessionWords(db: Db, sessionId: string): Promise<PracticeSessionWord[]> {
  // The sentences are in the order of `listSentencesToSend`; `\S` makes tabs and line breaks blank too.
  const rows = await db.query<SessionWordRow>(
    `SELECT sw.word_kindle_id AS id, w.word, wt.lemma, wt.meanings::text AS meanings, l.usage AS sentence,
  a.hint_used, a.result, a.answer_ms, (extract(epoch from a.answered_at) * 1000)::bigint AS answered_ms
FROM app.practice_session_words sw
JOIN app.trajectory_words w ON w.trajectory_id = sw.trajectory_id AND w.kindle_id = sw.word_kindle_id
JOIN app.word_translations wt ON wt.trajectory_id = sw.trajectory_id AND wt.word_kindle_id = sw.word_kindle_id
LEFT JOIN app.practice_answers a ON a.session_id = sw.session_id AND a.word_kindle_id = sw.word_kindle_id
LEFT JOIN LATERAL (
  SELECT usage FROM app.trajectory_lookups
  WHERE trajectory_id = sw.trajectory_id AND word_kindle_id = sw.word_kindle_id AND usage ~ '\\S'
  ORDER BY looked_up_at DESC NULLS LAST, kindle_id DESC
  LIMIT 1
) l ON true
WHERE sw.session_id = :s::uuid
ORDER BY sw.position`,
    { s: sessionId },
  );
  return rows.map((row) => ({
    wordId: row.id,
    word: row.word,
    translation: PracticeTranslation.parse({ lemma: row.lemma, meanings: JSON.parse(row.meanings) as unknown }),
    sentence: row.sentence,
    answer:
      row.result === null
        ? null
        : {
            wordId: row.id,
            hintUsed: row.hint_used === true,
            result: row.result,
            answerMs: Number(row.answer_ms),
            answeredAt: Number(row.answered_ms),
          },
  }));
}

/**
 * The end time and the counts of a session. It does not check whose session it is: callers find
 * the session under its trajectory first.
 */
export async function readState(db: Db, sessionId: string): Promise<PracticeSessionState> {
  const rows = await db.query<{
    ended_ms: number | string | null;
    words: number;
    answered: number;
    right_count: number;
    wrong_count: number;
    dont_know_count: number;
    hints: number;
  }>(
    `SELECT (extract(epoch from s.ended_at) * 1000)::bigint AS ended_ms,
  count(*)::int AS words,
  count(a.word_kindle_id)::int AS answered,
  (count(*) FILTER (WHERE a.result = 'right'))::int AS right_count,
  (count(*) FILTER (WHERE a.result = 'wrong'))::int AS wrong_count,
  (count(*) FILTER (WHERE a.result = 'dont-know'))::int AS dont_know_count,
  (count(*) FILTER (WHERE a.hint_used))::int AS hints
FROM app.practice_sessions s
JOIN app.practice_session_words sw ON sw.session_id = s.id
LEFT JOIN app.practice_answers a ON a.session_id = sw.session_id AND a.word_kindle_id = sw.word_kindle_id
WHERE s.id = :s::uuid
GROUP BY s.id`,
    { s: sessionId },
  );
  const row = rows[0];
  if (row === undefined) throw new Error("The practice session has no words");
  return {
    endedAt: row.ended_ms === null ? null : Number(row.ended_ms),
    result: {
      words: row.words,
      answered: row.answered,
      right: row.right_count,
      wrong: row.wrong_count,
      dontKnow: row.dont_know_count,
      hints: row.hints,
    },
  };
}
