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
});

afterEach(async () => {
  await pglite.close();
});

const insertBook = () =>
  db.query("INSERT INTO app.trajectory_books (trajectory_id, kindle_id) VALUES (:t::uuid, 'b1')", {
    t: trajectoryId,
  });
const insertWord = () =>
  db.query("INSERT INTO app.trajectory_words (trajectory_id, kindle_id) VALUES (:t::uuid, 'w1')", {
    t: trajectoryId,
  });
const insertLookup = () =>
  db.query(
    "INSERT INTO app.trajectory_lookups (trajectory_id, kindle_id, word_kindle_id, book_kindle_id) VALUES (:t::uuid, 'l1', 'w1', 'b1')",
    { t: trajectoryId },
  );

describe("upload tables migrations", () => {
  it("Scenario: Upload tables come from new migrations", async () => {
    expect(migrations.map((m) => m.id).slice(0, 3)).toEqual([
      "0001-create-users",
      "0002-create-trajectories",
      "0003-index-trajectory-names",
    ]);
    expect(migrations.map((m) => m.id).slice(3, 6)).toEqual([
      "0004-create-trajectory-books",
      "0005-create-trajectory-words",
      "0006-create-trajectory-lookups",
    ]);
    const tables = await db.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'app' AND table_name LIKE 'trajectory_%' ORDER BY table_name",
    );
    expect(tables.map((t) => t.table_name)).toEqual([
      "trajectory_books",
      "trajectory_lookups",
      "trajectory_words",
    ]);
  });

  it("Scenario: Database rejects a duplicate lookup in a trajectory", async () => {
    await insertBook();
    await insertWord();
    await insertLookup();
    await expect(insertBook()).rejects.toThrow();
    await expect(insertWord()).rejects.toThrow();
    await expect(insertLookup()).rejects.toThrow();
    const rows = await db.query<{ n: number | string }>(
      "SELECT count(*) AS n FROM app.trajectory_lookups",
    );
    expect(Number(rows[0]?.n)).toBe(1);
  });
});
