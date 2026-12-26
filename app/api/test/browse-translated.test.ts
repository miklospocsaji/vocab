import { PGlite } from "@electric-sql/pglite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { WordPageResponse } from "@vocab/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handleBrowse } from "../src/handlers/browse.ts";
import { handleUpload } from "../src/handlers/uploads.ts";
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

/** A new user's `en` → `hu` trajectory holding the uploaded file. */
async function trajectoryWith(sub: string, body: Uint8Array): Promise<string> {
  const u = await db.query<{ id: string }>(
    "INSERT INTO app.users (sub, email) VALUES (:sub, :email) RETURNING id",
    { sub, email: `${sub}@example.com` },
  );
  const t = await db.query<{ id: string }>(
    "INSERT INTO app.trajectories (user_id, name, foreign_language, own_language) VALUES (:u::uuid, 'T', 'en', 'hu') RETURNING id",
    { u: u[0]?.id ?? "" },
  );
  const id = t[0]?.id ?? "";
  const up = await handleUpload(db, { sub }, { id, body });
  expect(up.statusCode).toBe(200);
  return id;
}

/** A `vocab.db` with 4 words; "alpha" has three lookups in two books, the others one each. */
function fourWords(): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), "test-vocab-"));
  try {
    const path = join(dir, "v.db");
    const d = new DatabaseSync(path);
    d.exec(`BEGIN;
CREATE TABLE BOOK_INFO (id TEXT PRIMARY KEY, title TEXT, authors TEXT, lang TEXT);
CREATE TABLE WORDS (id TEXT PRIMARY KEY, word TEXT, stem TEXT, lang TEXT);
CREATE TABLE LOOKUPS (id TEXT PRIMARY KEY, word_key TEXT, book_key TEXT, usage TEXT, timestamp INTEGER);
INSERT INTO BOOK_INFO VALUES ('a', 'Book A', 'A', 'en'), ('b', 'Book B', 'B', 'en');
INSERT INTO WORDS VALUES ('en:alpha', 'alpha', 'alpha', 'en'), ('en:beta', 'beta', 'beta', 'en'),
  ('en:gamma', 'gamma', 'gamma', 'en'), ('en:delta', 'delta', 'delta', 'en');
INSERT INTO LOOKUPS VALUES ('l1', 'en:alpha', 'a', 'One alpha.', 1000), ('l2', 'en:alpha', 'a', 'Two alpha.', 2000),
  ('l3', 'en:alpha', 'b', 'Three alpha.', 3000), ('l4', 'en:beta', 'a', 'One beta.', 4000),
  ('l5', 'en:gamma', 'a', 'One gamma.', 5000), ('l6', 'en:delta', 'b', 'One delta.', 6000);
COMMIT;`);
    d.close();
    return new Uint8Array(readFileSync(path));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const fullFixture = () =>
  new Uint8Array(readFileSync(fileURLToPath(new URL("../../fixtures/vocab.db", import.meta.url))));

async function translate(id: string, wordId: string): Promise<void> {
  await db.query(
    `INSERT INTO app.word_translations (trajectory_id, word_kindle_id, lemma, meanings, sentences, model_id, input_tokens, output_tokens)
     VALUES (:t::uuid, :w, 'lemma', '[]'::jsonb, '[]'::jsonb, 'arn:model', 1200, 300)`,
    { t: id, w: wordId },
  );
}

async function page(id: string, query = "") {
  const res = await handleBrowse(db, { sub: "s1" }, {
    routeKey: "GET /trajectories/{id}/words",
    rawPath: `/trajectories/${id}/words`,
    rawQueryString: query,
    id,
  });
  expect(res.statusCode).toBe(200);
  return WordPageResponse.parse(JSON.parse(res.body));
}

describe("handleBrowse: translated words", () => {
  it("Scenario: Words response counts translated words", async () => {
    const id = await trajectoryWith("s1", fourWords());
    // The same words in another trajectory: its translations must not show in the first one.
    const other = await trajectoryWith("s2", fourWords());
    await translate(id, "en:alpha");
    await translate(other, "en:alpha");
    await translate(other, "en:beta");

    const body = await page(id);
    expect(body.total).toBe(4);
    expect(body.translatedCount).toBe(1);
    expect(Object.fromEntries(body.words.map((w) => [w.id, w.translated]))).toEqual({
      "en:alpha": true,
      "en:beta": false,
      "en:gamma": false,
      "en:delta": false,
    });
  });

  it("Scenario: Translated count follows the book filter", async () => {
    const id = await trajectoryWith("s1", fullFixture());
    const books = await db.query<{ id: string }>(
      "SELECT kindle_id AS id FROM app.trajectory_books WHERE trajectory_id = :t::uuid AND title = 'Project Hail Mary'",
      { t: id },
    );
    expect(books).toHaveLength(1);
    const book = books[0]?.id ?? "";
    const elsewhere = await db.query<{ id: string }>(
      `SELECT word_kindle_id AS id FROM app.trajectory_lookups WHERE trajectory_id = :t::uuid
GROUP BY word_kindle_id HAVING bool_and(book_kindle_id <> :book) ORDER BY word_kindle_id LIMIT 1`,
      { t: id, book },
    );
    expect(elsewhere).toHaveLength(1);
    await translate(id, elsewhere[0]?.id ?? "");

    const filtered = await page(id, `book=${encodeURIComponent(book)}`);
    expect(filtered.total).toBe(271);
    expect(filtered.translatedCount).toBe(0);
    expect(filtered.words.map((w) => w.translated)).toEqual(Array.from({ length: 25 }, () => false));

    // Without the filter the word is counted, on whichever page it is asked for.
    for (const p of ["1", "26"]) {
      const all = await page(id, `page=${p}`);
      expect(all.total).toBe(640);
      expect(all.translatedCount).toBe(1);
    }
  });
});
