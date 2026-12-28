import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handleTrajectories } from "../src/handlers/trajectories.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";

/** The migrations that shipped before practice, with the SHA-256 of their SQL. */
const EARLIER: readonly (readonly [id: string, sha256: string])[] = [
  ["0001-create-users", "b3c4bbf0b2d4ca4021905f720c4c9da852a1cd4724c391147e3c7fee123502e9"],
  ["0002-create-trajectories", "4a74b069e7cf23312b7eb4df4557c52a45151c98b82d4c97d01cfb65789a4723"],
  ["0003-index-trajectory-names", "a0a4464d92a5cad0496290eed1ead9417a6aa937457406cd77d94f4090c6afff"],
  ["0004-create-trajectory-books", "8f4942cfe9ce2e243833a747f6ecca0fb933e8a2f21d23176d20c0b4ca95cb40"],
  ["0005-create-trajectory-words", "b51c9d5a03c88a52a53cd19bcd258c23d2a12ed8d7ca86b65a5ec21ab86184d6"],
  ["0006-create-trajectory-lookups", "440540acae5d39c5b21bec5947fecbcbcfd9a597b8c7ebef3e266b81b0936b4c"],
  ["0007-index-trajectory-words-and-lookups", "f4a067d949730527c5b571f861c82968a2a0d3b2fb4e166a55b42483770cd86d"],
  ["0008-create-word-translations", "64f0d0a3cadccc2fdec350a87f185a2dfdb95b280dad604b8c172affb541b35a"],
  ["0009-create-translation-runs", "f2df4c0b8ae62b856556429f3d91e357407fc0dca374e5a4d3d8cab6a29555fb"],
];

const PRACTICE_TABLES = [
  "practice_answers",
  "practice_session_words",
  "practice_sessions",
  "practice_set_words",
  "practice_sets",
] as const;

let pglite: PGlite;
let db: Db;
let trajectoryId = "";
let otherTrajectoryId = "";

// Starting a database is the slow part, so the tests share one and each begins with its own data.
beforeAll(async () => {
  pglite = await PGlite.create();
  db = createPgliteDb(pglite);
  await migrate(db, migrations, { reset: false });
});

afterAll(async () => {
  await pglite.close();
});

beforeEach(async () => {
  await db.query("TRUNCATE app.users CASCADE");
  const userId = await insertedId("INSERT INTO app.users (sub, email) VALUES ('sub-1', 'sub-1@example.com') RETURNING id");
  trajectoryId = await insertTrajectory(userId, "English", "en");
  otherTrajectoryId = await insertTrajectory(userId, "German", "de");
});

async function insertedId(sql: string, params: Record<string, string> = {}): Promise<string> {
  const rows = await db.query<{ id: string }>(sql, params);
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("The insert returned no id");
  return id;
}

/** Inserts a trajectory with the words w1 and w2, and returns its id. */
async function insertTrajectory(userId: string, name: string, foreignLanguage: string): Promise<string> {
  const id = await insertedId(
    `INSERT INTO app.trajectories (user_id, name, foreign_language, own_language)
     VALUES (:u::uuid, :name, :foreign, 'hu') RETURNING id`,
    { u: userId, name, foreign: foreignLanguage },
  );
  await db.query(
    "INSERT INTO app.trajectory_words (trajectory_id, kindle_id) VALUES (:t::uuid, 'w1'), (:t::uuid, 'w2')",
    { t: id },
  );
  return id;
}

/** Inserts a set of the words w1 and w2 directly, and returns its id. */
async function insertSet(trajectory: string, state: "listed" | "deleted" = "listed"): Promise<string> {
  const id = await insertedId(
    `INSERT INTO app.practice_sets (trajectory_id, name, deleted_at)
     VALUES (:t::uuid, 'Evening', ${state === "deleted" ? "now()" : "NULL"}) RETURNING id`,
    { t: trajectory },
  );
  await db.query(
    `INSERT INTO app.practice_set_words (set_id, trajectory_id, word_kindle_id)
     VALUES (:s::uuid, :t::uuid, 'w1'), (:s::uuid, :t::uuid, 'w2')`,
    { s: id, t: trajectory },
  );
  return id;
}

/** Inserts a session of the words w2 and w1, in that order, directly, and returns its id. */
async function insertSession(trajectory: string, setId: string, state: "ended" | "unfinished"): Promise<string> {
  const id = await insertedId(
    `INSERT INTO app.practice_sessions (set_id, ended_at)
     VALUES (:s::uuid, ${state === "ended" ? "now()" : "NULL"}) RETURNING id`,
    { s: setId },
  );
  await db.query(
    `INSERT INTO app.practice_session_words (session_id, trajectory_id, word_kindle_id, position)
     VALUES (:s::uuid, :t::uuid, 'w2', 1), (:s::uuid, :t::uuid, 'w1', 2)`,
    { s: id, t: trajectory },
  );
  return id;
}

async function insertAnswer(sessionId: string, word: string, result: "right" | "wrong" | "dont-know"): Promise<void> {
  await db.query(
    `INSERT INTO app.practice_answers (session_id, word_kindle_id, hint_used, result, answer_ms)
     VALUES (:s::uuid, :word, false, :result, 5250)`,
    { s: sessionId, word, result },
  );
}

async function storedAnswers(): Promise<string[]> {
  const rows = await db.query<{ session_id: string; word_kindle_id: string; result: string }>(
    "SELECT session_id, word_kindle_id, result FROM app.practice_answers",
  );
  return rows.map((row) => `${row.session_id} ${row.word_kindle_id} ${row.result}`).sort();
}

async function storedIds(table: "practice_sets" | "practice_sessions"): Promise<string[]> {
  const rows = await db.query<{ id: string }>(`SELECT id FROM app.${table}`);
  return rows.map((row) => row.id).sort();
}

async function rowCounts(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of PRACTICE_TABLES) {
    const rows = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM app.${table}`);
    counts[table] = rows[0]?.n ?? -1;
  }
  return counts;
}

async function expectPracticeTables(): Promise<void> {
  const rows = await db.query<{ name: string }>(
    "SELECT table_name::text AS name FROM information_schema.tables WHERE table_schema = 'app'",
  );
  expect(rows.map((row) => row.name)).toEqual(expect.arrayContaining([...PRACTICE_TABLES]));
}

describe("practice migrations", () => {
  it("Scenario: Practice tables come from new migrations", async () => {
    const earlier = migrations
      .slice(0, EARLIER.length)
      .map((migration) => [migration.id, createHash("sha256").update(migration.sql).digest("hex")]);
    expect(earlier).toEqual(EARLIER);

    expect(migrations.slice(EARLIER.length, EARLIER.length + 3).map((migration) => migration.id)).toEqual([
      "0010-create-practice-sets",
      "0011-create-practice-sessions",
      "0012-create-practice-answers",
    ]);
    await expectPracticeTables();
  });

  it("Scenario: Database rejects a second answer for a word of a session", async () => {
    await expectPracticeTables();
    const setId = await insertSet(trajectoryId);
    const first = await insertSession(trajectoryId, setId, "ended");
    const second = await insertSession(trajectoryId, setId, "unfinished");
    // The session's other word, and the same word in another session, do not stand in the way.
    await insertAnswer(first, "w1", "right");
    await insertAnswer(first, "w2", "dont-know");
    await insertAnswer(second, "w1", "right");

    await expect(insertAnswer(second, "w1", "wrong")).rejects.toThrow(/duplicate key|unique/i);
    expect(await storedAnswers()).toEqual(
      [`${first} w1 right`, `${first} w2 dont-know`, `${second} w1 right`].sort(),
    );
  });

  it("Scenario: Database rejects a second unfinished session of a set", async () => {
    await expectPracticeTables();
    const setId = await insertSet(trajectoryId);
    const otherSetId = await insertSet(trajectoryId);
    // Ended sessions, and another set's unfinished session, do not stand in the way.
    const allowed = [
      await insertSession(trajectoryId, setId, "ended"),
      await insertSession(trajectoryId, setId, "ended"),
      await insertSession(trajectoryId, otherSetId, "unfinished"),
      await insertSession(trajectoryId, setId, "unfinished"),
    ].sort();

    await expect(insertSession(trajectoryId, setId, "unfinished")).rejects.toThrow(/duplicate key|unique/i);
    expect(await storedIds("practice_sessions")).toEqual(allowed);
  });

  it("Scenario: Deleting a trajectory deletes its practice data", async () => {
    await expectPracticeTables();
    const insertPractised = async (trajectory: string, state: "listed" | "deleted") => {
      const setId = await insertSet(trajectory, state);
      const sessionId = await insertSession(trajectory, setId, "ended");
      await insertAnswer(sessionId, "w1", "right");
      await insertAnswer(sessionId, "w2", "wrong");
      return { setId, sessionId };
    };
    await insertPractised(trajectoryId, "listed");
    await insertPractised(trajectoryId, "deleted");
    const kept = await insertPractised(otherTrajectoryId, "listed");
    expect(await rowCounts()).toEqual({
      practice_answers: 6,
      practice_session_words: 6,
      practice_sessions: 3,
      practice_set_words: 6,
      practice_sets: 3,
    });

    const response = await handleTrajectories(
      db,
      { sub: "sub-1", accessToken: "t" },
      () => Promise.resolve({ sub: "sub-1", email: "sub-1@example.com" }),
      { routeKey: "DELETE /trajectories/{id}", id: trajectoryId },
    );

    expect(response.statusCode).toBe(204);
    // Only the other trajectory's practice data is left.
    expect(await rowCounts()).toEqual({
      practice_answers: 2,
      practice_session_words: 2,
      practice_sessions: 1,
      practice_set_words: 2,
      practice_sets: 1,
    });
    expect(await storedIds("practice_sets")).toEqual([kept.setId]);
    expect(await storedIds("practice_sessions")).toEqual([kept.sessionId]);
    expect(await storedAnswers()).toEqual([`${kept.sessionId} w1 right`, `${kept.sessionId} w2 wrong`]);
  });
});
