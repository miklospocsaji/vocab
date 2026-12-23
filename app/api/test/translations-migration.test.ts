import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";

let pglite: PGlite;
let db: Db;
let trajectoryId = "";

beforeEach(async () => {
  pglite = await PGlite.create();
  db = createPgliteDb(pglite);
  await migrate(db, migrations, { reset: false });
  const u = await db.query<{ id: string }>(
    "INSERT INTO app.users (sub, email) VALUES ('s1', 'a@example.com') RETURNING id",
  );
  const t = await db.query<{ id: string }>(
    "INSERT INTO app.trajectories (user_id, name, foreign_language, own_language) VALUES (:u::uuid, 'T', 'en', 'hu') RETURNING id",
    { u: u[0]?.id ?? "" },
  );
  trajectoryId = t[0]?.id ?? "";
  await db.query("INSERT INTO app.trajectory_words (trajectory_id, kindle_id) VALUES (:t::uuid, 'w1')", {
    t: trajectoryId,
  });
});

afterEach(async () => {
  await pglite.close();
});

const insertTranslation = () =>
  db.query(
    `INSERT INTO app.word_translations (trajectory_id, word_kindle_id, lemma, meanings, sentences, model_id, input_tokens, output_tokens)
     VALUES (:t::uuid, 'w1', 'lemma', '[]'::jsonb, '[]'::jsonb, 'arn:model', 1200, 300)`,
    { t: trajectoryId },
  );

const count = async (): Promise<number> => {
  const rows = await db.query<{ n: number | string }>("SELECT count(*) AS n FROM app.word_translations");
  return Number(rows[0]?.n);
};

describe("word translations migration", () => {
  it("Scenario: Translations table comes from a new migration", async () => {
    expect(migrations.map((m) => m.id).slice(0, 8)).toEqual([
      "0001-create-users",
      "0002-create-trajectories",
      "0003-index-trajectory-names",
      "0004-create-trajectory-books",
      "0005-create-trajectory-words",
      "0006-create-trajectory-lookups",
      "0007-index-trajectory-words-and-lookups",
      "0008-create-word-translations",
    ]);
    const fks = await db.query<{ foreign_table: string }>(
      `SELECT ccu.table_name AS foreign_table
       FROM information_schema.table_constraints tc
       JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name AND ccu.constraint_schema = tc.constraint_schema
       WHERE tc.table_schema = 'app' AND tc.table_name = 'word_translations' AND tc.constraint_type = 'FOREIGN KEY'`,
    );
    expect(fks.map((f) => f.foreign_table)).toContain("trajectory_words");
  });

  it("Scenario: Database rejects a second translation of a word", async () => {
    await insertTranslation();
    await expect(insertTranslation()).rejects.toThrow();
    expect(await count()).toBe(1);
  });

  it("Scenario: Deleting a trajectory deletes its translations", async () => {
    await insertTranslation();
    expect(await count()).toBe(1);
    await db.query("DELETE FROM app.trajectories WHERE id = :t::uuid", { t: trajectoryId });
    expect(await count()).toBe(0);
  });
});
