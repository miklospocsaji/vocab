import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";

let pglite: PGlite;
let db: Db;

beforeEach(async () => {
  pglite = await PGlite.create();
  db = createPgliteDb(pglite);
  await migrate(db, migrations, { reset: false });
});

afterEach(async () => {
  await pglite.close();
});

async function addUser(sub: string): Promise<string> {
  const rows = await db.query<{ id: string }>(
    "INSERT INTO app.users (sub, email) VALUES (:sub, 'a@example.com') RETURNING id",
    { sub },
  );
  return rows[0]?.id ?? "";
}

async function insert(userId: string, name: string, foreign: string, own: string): Promise<void> {
  await db.query(
    "INSERT INTO app.trajectories (user_id, name, foreign_language, own_language) VALUES (:userId, :name, :foreign, :own)",
    { userId, name, foreign, own },
  );
}

async function count(): Promise<number> {
  const rows = await db.query<{ n: number | string }>("SELECT count(*) AS n FROM app.trajectories");
  return Number(rows[0]?.n);
}

describe("trajectories migrations", () => {
  it("Scenario: Trajectories table comes from a new migration", async () => {
    expect(migrations.map((m) => m.id).slice(0, 3)).toEqual([
      "0001-create-users",
      "0002-create-trajectories",
      "0003-index-trajectory-names",
    ]);
    expect(migrations[0]?.sql).toContain("CREATE TABLE app.users");
    const fks = await db.query<{ ref: string }>(
      `SELECT confrelid::regclass::text AS ref FROM pg_constraint
       WHERE conrelid = 'app.trajectories'::regclass AND contype = 'f'`,
    );
    expect(fks.map((f) => f.ref)).toEqual(["app.users"]);
    const columns = await db.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_schema = 'app' AND table_name = 'trajectories' ORDER BY column_name",
    );
    expect(columns.map((c) => c.column_name)).toEqual([
      "created_at",
      "foreign_language",
      "id",
      "name",
      "own_language",
      "user_id",
    ]);
  });

  it("Scenario: Database rejects equal languages", async () => {
    const u = await addUser("s1");
    await insert(u, "Ok", "en", "hu");
    await expect(insert(u, "Same", "en", "en")).rejects.toThrow();
    expect(await count()).toBe(1);
  });

  it("Scenario: Database rejects a duplicate pair for the same user", async () => {
    const u = await addUser("s1");
    await insert(u, "First", "en", "hu");
    await expect(insert(u, "Second", "en", "hu")).rejects.toThrow();
    expect(await count()).toBe(1);
  });

  it("Scenario: Database rejects a case-insensitive duplicate name for the same user", async () => {
    const u = await addUser("s1");
    await insert(u, "Books", "en", "hu");
    await expect(insert(u, "books", "de", "hu")).rejects.toThrow();
    expect(await count()).toBe(1);
  });

  it("Scenario: Different users may hold the same pair and name", async () => {
    const a = await addUser("s1");
    const b = await addUser("s2");
    await insert(a, "Books", "en", "hu");
    await insert(b, "Books", "en", "hu");
    expect(await count()).toBe(2);
  });
});
