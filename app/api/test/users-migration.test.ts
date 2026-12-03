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
});

afterEach(async () => {
  await pglite.close();
});

describe("users migration", () => {
  it("Scenario: Users table comes from a new migration", async () => {
    expect(migrations[0]?.id).toBe("0001-create-users");
    await migrate(db, migrations, { reset: false });

    const columns = await db.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_schema = 'app' AND table_name = 'users' ORDER BY column_name",
    );
    expect(columns.map((c) => c.column_name)).toEqual(["created_at", "email", "id", "sub"]);

    await db.query("INSERT INTO app.users (sub, email) VALUES ('s1', 'a@example.com')");
    await expect(db.query("INSERT INTO app.users (sub, email) VALUES ('s1', 'b@example.com')")).rejects.toThrow();
    const rows = await db.query<{ id: string }>("SELECT id FROM app.users");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
  });
});
