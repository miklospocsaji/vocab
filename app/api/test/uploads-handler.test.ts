import { PGlite } from "@electric-sql/pglite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { ApiErrorResponse, UPLOAD_MAX_BYTES, UPLOAD_MESSAGES, UploadResponse } from "@vocab/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handleUpload } from "../src/handlers/uploads.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";

const fixture = (name: string) =>
  new Uint8Array(readFileSync(fileURLToPath(new URL(`../../fixtures/${name}`, import.meta.url))));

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

async function trajectory(sub: string, lang = "en"): Promise<string> {
  const u = await db.query<{ id: string }>(
    "INSERT INTO app.users (sub, email) VALUES (:sub, :email) RETURNING id",
    { sub, email: `${sub}@example.com` },
  );
  const t = await db.query<{ id: string }>(
    "INSERT INTO app.trajectories (user_id, name, foreign_language, own_language) VALUES (:u::uuid, 'T', :f, 'hu') RETURNING id",
    { u: u[0]?.id ?? "", f: lang },
  );
  return t[0]?.id ?? "";
}

async function stored(): Promise<number> {
  let n = 0;
  for (const t of ["books", "words", "lookups"]) {
    const r = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM app.trajectory_${t}`);
    n += r[0]?.n ?? 0;
  }
  return n;
}

function sqliteFile(build: (d: DatabaseSync) => void): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), "test-vocab-"));
  try {
    const path = join(dir, "v.db");
    const d = new DatabaseSync(path);
    build(d);
    d.close();
    return new Uint8Array(readFileSync(path));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const SCHEMA = [
  "CREATE TABLE BOOK_INFO (id TEXT PRIMARY KEY, title TEXT, authors TEXT, lang TEXT)",
  "CREATE TABLE WORDS (id TEXT PRIMARY KEY, word TEXT, stem TEXT, lang TEXT)",
  "CREATE TABLE LOOKUPS (id TEXT PRIMARY KEY, word_key TEXT, book_key TEXT, usage TEXT, timestamp INTEGER)",
];

function expectRefusal(res: { statusCode: number; body: string }, status: number, message: string): void {
  expect(res.statusCode).toBe(status);
  expect(ApiErrorResponse.parse(JSON.parse(res.body)).message).toBe(message);
}

describe("handleUpload", () => {
  it("Scenario: Upload answers 200 with the counts", async () => {
    const id = await trajectory("s1");
    const res = await handleUpload(db, { sub: "s1" }, { id, body: fixture("vocab-older.db") });
    expect(res.statusCode).toBe(200);
    expect(UploadResponse.parse(JSON.parse(res.body))).toEqual({
      booksAdded: 4,
      wordsAdded: 492,
      lookupsAdded: 550,
      lookupsSkipped: 0,
    });
  });

  it("Scenario: Large file is stored", async () => {
    const id = await trajectory("s1");
    const body = sqliteFile((d) => {
      for (const s of SCHEMA) d.exec(s);
      d.exec("INSERT INTO BOOK_INFO VALUES ('b1', 'Big', 'A', 'en')");
      d.exec("BEGIN");
      const w = d.prepare("INSERT INTO WORDS VALUES (?, ?, ?, 'en')");
      const l = d.prepare("INSERT INTO LOOKUPS VALUES (?, ?, 'b1', ?, ?)");
      for (let i = 0; i < 2000; i++) w.run(`en:w${String(i)}`, `w${String(i)}`, `w${String(i)}`);
      for (let i = 0; i < 3000; i++) {
        l.run(`l${String(i)}`, `en:w${String(i % 2000)}`, `sentence ${String(i)}`, 1000 + i);
      }
      d.exec("COMMIT");
    });
    const res = await handleUpload(db, { sub: "s1" }, { id, body });
    expect(res.statusCode).toBe(200);
    expect(UploadResponse.parse(JSON.parse(res.body))).toEqual({
      booksAdded: 1,
      wordsAdded: 2000,
      lookupsAdded: 3000,
      lookupsSkipped: 0,
    });
    expect(await stored()).toBe(5001);
  });

  it("Scenario: Lookups from another language are skipped", async () => {
    const id = await trajectory("s1", "de");
    const res = await handleUpload(db, { sub: "s1" }, { id, body: fixture("vocab.db") });
    expect(res.statusCode).toBe(200);
    expect(UploadResponse.parse(JSON.parse(res.body))).toEqual({
      booksAdded: 0,
      wordsAdded: 0,
      lookupsAdded: 0,
      lookupsSkipped: 733,
    });
    expect(await stored()).toBe(0);
  });

  it("Scenario: Empty file is not a vocab.db", async () => {
    const id = await trajectory("s1");
    const res = await handleUpload(db, { sub: "s1" }, { id, body: new Uint8Array(0) });
    expectRefusal(res, 400, UPLOAD_MESSAGES.notVocabDb);
    expect(await stored()).toBe(0);
  });

  it("Scenario: Non-SQLite file is not a vocab.db", async () => {
    const id = await trajectory("s1");
    const body = new TextEncoder().encode("this is just a plain text file, not a database at all.\n".repeat(20));
    const res = await handleUpload(db, { sub: "s1" }, { id, body });
    expectRefusal(res, 400, UPLOAD_MESSAGES.notVocabDb);
    expect(await stored()).toBe(0);
  });

  it("Scenario: File missing a table is not a vocab.db", async () => {
    const id = await trajectory("s1");
    const body = sqliteFile((d) => {
      d.exec(SCHEMA[0] ?? "");
      d.exec(SCHEMA[1] ?? "");
    });
    const res = await handleUpload(db, { sub: "s1" }, { id, body });
    expectRefusal(res, 400, UPLOAD_MESSAGES.notVocabDb);
    expect(await stored()).toBe(0);
  });

  it("Scenario: File without lookups is refused", async () => {
    const id = await trajectory("s1");
    const body = sqliteFile((d) => {
      for (const s of SCHEMA) d.exec(s);
    });
    const res = await handleUpload(db, { sub: "s1" }, { id, body });
    expectRefusal(res, 400, UPLOAD_MESSAGES.noLookups);
    expect(await stored()).toBe(0);
  });

  it("Scenario: Damaged file is refused", async () => {
    const id = await trajectory("s1");
    const body = sqliteFile((d) => {
      for (const s of SCHEMA) d.exec(s);
      d.exec("INSERT INTO BOOK_INFO VALUES ('b1', 'T', 'A', 'en')");
      d.exec("INSERT INTO LOOKUPS VALUES ('l1', 'en:missing', 'b1', 'x', 1)");
    });
    const res = await handleUpload(db, { sub: "s1" }, { id, body });
    expectRefusal(res, 400, UPLOAD_MESSAGES.damaged);
    expect(await stored()).toBe(0);
  });

  it("Scenario: File over 4 MB is refused with 413", async () => {
    const id = await trajectory("s1");
    const res = await handleUpload(db, { sub: "s1" }, { id, body: new Uint8Array(UPLOAD_MAX_BYTES + 1) });
    expectRefusal(res, 413, UPLOAD_MESSAGES.tooLarge);
    expect(await stored()).toBe(0);
  });

  it("Scenario: Error messages hold no server path", async () => {
    const id = await trajectory("s1");
    const fixed = new Set<string>(Object.values(UPLOAD_MESSAGES));
    const bodies = [
      new Uint8Array(0),
      new TextEncoder().encode("plain text, no database here ".repeat(30)),
      sqliteFile((d) => {
        for (const s of SCHEMA) d.exec(s);
      }),
      sqliteFile((d) => {
        for (const s of SCHEMA) d.exec(s);
        d.exec("INSERT INTO LOOKUPS VALUES ('l1', 'en:missing', 'b1', 'x', 1)");
      }),
      new Uint8Array(UPLOAD_MAX_BYTES + 1),
    ];
    for (const body of bodies) {
      const res = await handleUpload(db, { sub: "s1" }, { id, body });
      expect([400, 413]).toContain(res.statusCode);
      const message = ApiErrorResponse.parse(JSON.parse(res.body)).message;
      expect(fixed.has(message)).toBe(true);
      expect(message).not.toMatch(/\/|\\|tmp/);
    }
  });

  it("Scenario: Upload into another user's trajectory gets 404", async () => {
    const id = await trajectory("owner");
    await trajectory("intruder");
    const res = await handleUpload(db, { sub: "intruder" }, { id, body: fixture("vocab.db") });
    expectRefusal(res, 404, UPLOAD_MESSAGES.trajectoryNotFound);
    expect(await stored()).toBe(0);
  });

  it("Scenario: Upload into an unknown trajectory gets 404", async () => {
    await trajectory("s1");
    const res = await handleUpload(
      db,
      { sub: "s1" },
      { id: "00000000-0000-4000-8000-000000000000", body: fixture("vocab.db") },
    );
    expectRefusal(res, 404, UPLOAD_MESSAGES.trajectoryNotFound);
  });
});
