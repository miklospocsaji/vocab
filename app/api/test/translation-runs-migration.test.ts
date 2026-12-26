import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach,describe, expect, it } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handleTrajectories } from "../src/handlers/trajectories.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";

/** The migrations that shipped before translation runs, with the SHA-256 of their SQL. */
const EARLIER: readonly (readonly [id: string, sha256: string])[] = [
  ["0001-create-users", "b3c4bbf0b2d4ca4021905f720c4c9da852a1cd4724c391147e3c7fee123502e9"],
  ["0002-create-trajectories", "4a74b069e7cf23312b7eb4df4557c52a45151c98b82d4c97d01cfb65789a4723"],
  ["0003-index-trajectory-names", "a0a4464d92a5cad0496290eed1ead9417a6aa937457406cd77d94f4090c6afff"],
  ["0004-create-trajectory-books", "8f4942cfe9ce2e243833a747f6ecca0fb933e8a2f21d23176d20c0b4ca95cb40"],
  ["0005-create-trajectory-words", "b51c9d5a03c88a52a53cd19bcd258c23d2a12ed8d7ca86b65a5ec21ab86184d6"],
  ["0006-create-trajectory-lookups", "440540acae5d39c5b21bec5947fecbcbcfd9a597b8c7ebef3e266b81b0936b4c"],
  ["0007-index-trajectory-words-and-lookups", "f4a067d949730527c5b571f861c82968a2a0d3b2fb4e166a55b42483770cd86d"],
  ["0008-create-word-translations", "64f0d0a3cadccc2fdec350a87f185a2dfdb95b280dad604b8c172affb541b35a"],
];

let pglite: PGlite;
let db: Db;
let trajectoryId = "";
let otherTrajectoryId = "";

async function insertTrajectory(userId: string, name: string, foreignLanguage: string): Promise<string> {
  const rows = await db.query<{ id: string }>(
    `INSERT INTO app.trajectories (user_id, name, foreign_language, own_language)
     VALUES (:u::uuid, :name, :foreign, 'hu') RETURNING id`,
    { u: userId, name, foreign: foreignLanguage },
  );
  const id = rows[0]?.id ?? "";
  await db.query(
    "INSERT INTO app.trajectory_words (trajectory_id, kindle_id) VALUES (:t::uuid, 'w1'), (:t::uuid, 'w2')",
    { t: id },
  );
  return id;
}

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
  const users = await db.query<{ id: string }>(
    "INSERT INTO app.users (sub, email) VALUES ('sub-1', 'sub-1@example.com') RETURNING id",
  );
  const userId = users[0]?.id ?? "";
  trajectoryId = await insertTrajectory(userId, "English", "en");
  otherTrajectoryId = await insertTrajectory(userId, "German", "de");
});

/** Inserts a run of the words w1 and w2 directly, and returns its id. */
async function insertRun(trajectory: string, state: "finished" | "unfinished"): Promise<string> {
  const rows = await db.query<{ id: string }>(
    `INSERT INTO app.translation_runs (trajectory_id, scope, word_count, ended_at)
     VALUES (:t::uuid, 'all', 2, ${state === "finished" ? "now()" : "NULL"}) RETURNING id`,
    { t: trajectory },
  );
  const id = rows[0]?.id ?? "";
  await db.query(
    `INSERT INTO app.translation_run_words (run_id, trajectory_id, word_kindle_id, had_translation)
     VALUES (:r::uuid, :t::uuid, 'w1', false), (:r::uuid, :t::uuid, 'w2', true)`,
    { r: id, t: trajectory },
  );
  return id;
}

async function storedRunIds(): Promise<string[]> {
  const rows = await db.query<{ id: string }>("SELECT id FROM app.translation_runs");
  return rows.map((row) => row.id).sort();
}

async function storedRunWords(): Promise<string[]> {
  const rows = await db.query<{ run_id: string; word_kindle_id: string }>(
    "SELECT run_id, word_kindle_id FROM app.translation_run_words",
  );
  return rows.map((row) => `${row.run_id} ${row.word_kindle_id}`).sort();
}

async function referencedTables(table: string): Promise<string[]> {
  const rows = await db.query<{ name: string }>(
    `SELECT target.relname::text AS name
     FROM pg_constraint c
     JOIN pg_class source ON source.oid = c.conrelid
     JOIN pg_namespace n ON n.oid = source.relnamespace
     JOIN pg_class target ON target.oid = c.confrelid
     WHERE c.contype = 'f' AND n.nspname = 'app' AND source.relname = :table`,
    { table },
  );
  return rows.map((row) => row.name).sort();
}

describe("translation runs migration", () => {
  it("Scenario: Runs table comes from a new migration", async () => {
    const earlier = migrations
      .slice(0, EARLIER.length)
      .map((migration) => [migration.id, createHash("sha256").update(migration.sql).digest("hex")]);
    expect(earlier).toEqual(EARLIER);
    expect(migrations[EARLIER.length]?.id).toBe("0009-create-translation-runs");

    expect(await referencedTables("translation_runs")).toEqual(["trajectories"]);
    // A run's words reach the trajectory through its words, and through the run.
    expect(await referencedTables("translation_run_words")).toEqual(["trajectory_words", "translation_runs"]);
  });

  it("Scenario: Database rejects a second unfinished run", async () => {
    // Finished runs, and another trajectory's unfinished run, do not stand in the way.
    const allowed = [
      await insertRun(trajectoryId, "finished"),
      await insertRun(trajectoryId, "finished"),
      await insertRun(otherTrajectoryId, "unfinished"),
      await insertRun(trajectoryId, "unfinished"),
    ].sort();

    await expect(insertRun(trajectoryId, "unfinished")).rejects.toThrow(/duplicate key|unique/i);
    expect(await storedRunIds()).toEqual(allowed);
  });

  it("Scenario: Deleting a trajectory deletes its runs", async () => {
    const finished = await insertRun(trajectoryId, "finished");
    const unfinished = await insertRun(trajectoryId, "unfinished");
    const kept = await insertRun(otherTrajectoryId, "unfinished");
    expect(await storedRunIds()).toEqual([finished, unfinished, kept].sort());
    expect(await storedRunWords()).toHaveLength(6);

    const response = await handleTrajectories(
      db,
      { sub: "sub-1", accessToken: "t" },
      () => Promise.resolve({ sub: "sub-1", email: "sub-1@example.com" }),
      { routeKey: "DELETE /trajectories/{id}", id: trajectoryId },
    );

    expect(response.statusCode).toBe(204);
    expect(await storedRunIds()).toEqual([kept]);
    expect(await storedRunWords()).toEqual([`${kept} w1`, `${kept} w2`]);
  });
});
