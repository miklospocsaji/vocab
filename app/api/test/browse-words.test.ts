import { PGlite } from "@electric-sql/pglite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  ApiErrorResponse,
  BROWSE_MESSAGES,
  TrajectoryDetailResponse,
  WordPageResponse,
} from "@vocab/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { handleBrowse } from "../src/handlers/browse.ts";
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
  const existing = await db.query<{ id: string }>("SELECT id FROM app.users WHERE sub = :sub", { sub });
  let userId = existing[0]?.id;
  if (userId === undefined) {
    const u = await db.query<{ id: string }>(
      "INSERT INTO app.users (sub, email) VALUES (:sub, :email) RETURNING id",
      { sub, email: `${sub}@example.com` },
    );
    userId = u[0]?.id ?? "";
  }
  const t = await db.query<{ id: string }>(
    "INSERT INTO app.trajectories (user_id, name, foreign_language, own_language) VALUES (:u::uuid, 'T', :f, 'hu') RETURNING id",
    { u: userId, f: lang },
  );
  return t[0]?.id ?? "";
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

interface Spec {
  books: [string, string][];
  words: string[];
  lookups: [string, string, string, number][]; // id, word, book, timestamp
}

function file(spec: Spec): Uint8Array {
  return sqliteFile((d) => {
    for (const s of SCHEMA) d.exec(s);
    // One transaction: thousands of autocommitted inserts take tens of seconds on a slow disk.
    d.exec("BEGIN");
    for (const [id, title] of spec.books) {
      d.prepare("INSERT INTO BOOK_INFO VALUES (?, ?, 'A', 'en')").run(id, title);
    }
    for (const w of spec.words) d.prepare("INSERT INTO WORDS VALUES (?, ?, ?, 'en')").run(`en:${w}`, w, w);
    for (const [id, w, b, ts] of spec.lookups) {
      d.prepare("INSERT INTO LOOKUPS VALUES (?, ?, ?, 'a sentence', ?)").run(id, `en:${w}`, b, ts);
    }
    d.exec("COMMIT");
  });
}

async function upload(id: string, body: Uint8Array, sub = "s1"): Promise<void> {
  const up = await handleUpload(db, { sub }, { id, body });
  expect(up.statusCode).toBe(200);
}

async function uploaded(): Promise<string> {
  const id = await trajectory("s1");
  await upload(id, fixture("vocab.db"));
  return id;
}

function words(sub: string, id: string, query = "") {
  return handleBrowse(db, { sub }, {
    routeKey: "GET /trajectories/{id}/words",
    rawPath: `/trajectories/${id}/words`,
    rawQueryString: query,
    id,
  });
}

async function page(id: string, query = "") {
  const res = await words("s1", id, query);
  expect(res.statusCode).toBe(200);
  return WordPageResponse.parse(JSON.parse(res.body));
}

function expectRefusal(res: { statusCode: number; body: string }, status: number, message?: string): void {
  expect(res.statusCode).toBe(status);
  const parsed = ApiErrorResponse.parse(JSON.parse(res.body));
  if (message !== undefined) expect(parsed.message).toBe(message);
  else expect(parsed.message.length).toBeGreaterThan(0);
}

async function bookId(id: string, title: string): Promise<string> {
  const res = await handleBrowse(db, { sub: "s1" }, {
    routeKey: "GET /trajectories/{id}",
    rawPath: `/trajectories/${id}`,
    rawQueryString: "",
    id,
  });
  const detail = TrajectoryDetailResponse.parse(JSON.parse(res.body));
  return detail.books.find((b) => b.title === title)?.id ?? "missing";
}

describe("handleBrowse: words page", () => {
  it("Scenario: First page of words in default order", async () => {
    const id = await uploaded();
    const body = await page(id);
    expect(body.words).toHaveLength(25);
    expect(body.total).toBe(640);
    expect(body.words.slice(0, 3).map((w) => [w.word, w.lookupCount])).toEqual([
      ["untenable", 1],
      ["indebted", 3],
      ["accrue", 1],
    ]);
  });

  it("Scenario: Last page holds the remaining words", async () => {
    const id = await uploaded();
    const body = await page(id, "page=26");
    expect(body.words).toHaveLength(15);
    expect(body.total).toBe(640);
  });

  it("Scenario: Page past the end is refused", async () => {
    const id = await uploaded();
    expectRefusal(await words("s1", id, "page=27"), 400);
  });

  it("Scenario: First page of a trajectory without words is empty", async () => {
    const id = await trajectory("s1");
    const body = await page(id, "page=1");
    expect(body.words).toEqual([]);
    expect(body.total).toBe(0);
  });

  it("Scenario: Large trajectory is paged", async () => {
    const id = await trajectory("s1");
    const body = file({
      books: [["b1", "Big"]],
      words: Array.from({ length: 2500 }, (_, i) => `w${String(i)}`),
      lookups: Array.from({ length: 3000 }, (_, i): [string, string, string, number] => [
        `l${String(i)}`,
        `w${String(i % 2500)}`,
        "b1",
        1000 + i,
      ]),
    });
    await upload(id, body);
    for (const p of [1, 100]) {
      const res = await page(id, `page=${String(p)}`);
      expect(res.words).toHaveLength(25);
      expect(res.total).toBe(2500);
    }
  }, 60_000);

  it("Scenario: Word in several books counts its other books", async () => {
    const id = await trajectory("s1");
    await upload(
      id,
      file({
        books: [
          ["a", "Book A"],
          ["b", "Book B"],
        ],
        words: ["many"],
        lookups: [
          ["l1", "many", "a", 1000],
          ["l2", "many", "b", 2000],
        ],
      }),
    );
    const body = await page(id);
    expect(body.words).toHaveLength(1);
    expect(body.words[0]?.lastBookTitle).toBe("Book B");
    expect(body.words[0]?.otherBookCount).toBe(1);
    expect(body.words[0]?.lookupCount).toBe(2);
  });

  it("Scenario: Another user's words get 404", async () => {
    const id = await uploaded();
    await trajectory("s2");
    expect((await words("s1", id)).statusCode).toBe(200);
    expectRefusal(await words("s2", id), 404, BROWSE_MESSAGES.trajectoryNotFound);
    expectRefusal(
      await words("s1", "00000000-0000-4000-8000-000000000000"),
      404,
      BROWSE_MESSAGES.trajectoryNotFound,
    );
  });
});

describe("handleBrowse: word order", () => {
  it("Scenario: Most lookups order", async () => {
    const id = await uploaded();
    const body = await page(id, "sort=lookups");
    expect(body.words.slice(0, 3).map((w) => [w.word, w.lookupCount])).toEqual([
      ["propulsion", 6],
      ["carapace", 4],
      ["indebted", 3],
    ]);
  });

  it("Scenario: A to Z order", async () => {
    const id = await uploaded();
    const body = await page(id, "sort=az");
    expect(body.words.slice(0, 3).map((w) => w.word)).toEqual(["abhors", "accrue", "adhesive"]);

    // accents, case and punctuation are ignored by the sort key
    const other = await trajectory("s3");
    await upload(
      other,
      file({
        books: [["b", "B"]],
        words: ["Zed", "apple", "Éclair", "'tis", "Straße"],
        lookups: [
          ["l1", "Zed", "b", 1],
          ["l2", "apple", "b", 2],
          ["l3", "Éclair", "b", 3],
          ["l4", "'tis", "b", 4],
          ["l5", "Straße", "b", 5],
        ],
      }),
      "s3",
    );
    const res = await words("s3", other, "sort=az");
    expect(res.statusCode).toBe(200);
    const accented = WordPageResponse.parse(JSON.parse(res.body));
    expect(accented.words.map((w) => w.word)).toEqual(["apple", "Éclair", "Straße", "'tis", "Zed"]);
  });

  it("Scenario: Equal lookup counts are ordered by newest last lookup", async () => {
    const id = await trajectory("s1");
    await upload(
      id,
      file({
        books: [["b", "B"]],
        words: ["older", "newer"],
        lookups: [
          ["l1", "older", "b", 1000],
          ["l2", "newer", "b", 2000],
        ],
      }),
    );
    const body = await page(id, "sort=lookups");
    expect(body.words.map((w) => w.word)).toEqual(["newer", "older"]);
  });

  it("Scenario: Same data gives the same order", async () => {
    const id = await uploaded();
    for (const query of ["sort=last", "sort=lookups", "sort=az"]) {
      const runs: string[][] = [];
      for (let run = 0; run < 2; run++) {
        const ids: string[] = [];
        for (const p of [1, 2, 13, 26]) {
          const body = await page(id, `${query}&page=${String(p)}`);
          ids.push(...body.words.map((w) => w.id));
        }
        runs.push(ids);
      }
      expect(runs[0]).toEqual(runs[1]);
      expect(runs[0]).toHaveLength(25 * 3 + 15);
      expect(new Set(runs[0]).size).toBe(25 * 3 + 15);
    }
  }, 60_000);

  it("Scenario: Invalid sort or page is refused", async () => {
    const id = await uploaded();
    expectRefusal(await words("s1", id, "sort=bogus"), 400);
    expectRefusal(await words("s1", id, "page=0"), 400);
  });
});

describe("handleBrowse: book filter", () => {
  it("Scenario: Book filter returns that book's words", async () => {
    const id = await uploaded();
    const book = await bookId(id, "Project Hail Mary");
    const body = await page(id, `book=${encodeURIComponent(book)}`);
    expect(body.total).toBe(271);
    expect(body.words.slice(0, 3).map((w) => w.word)).toEqual(["tissue", "thrum", "maladies"]);
  });

  it("Scenario: Book filter counts that book's lookups only", async () => {
    const id = await trajectory("s1");
    await upload(
      id,
      file({
        books: [
          ["a", "Book A"],
          ["b", "Book B"],
        ],
        words: ["w"],
        lookups: [
          ["l1", "w", "a", 1000],
          ["l2", "w", "a", 2000],
          ["l3", "w", "b", 3000],
        ],
      }),
    );
    const body = await page(id, "book=a");
    expect(body.total).toBe(1);
    expect(body.words[0]).toMatchObject({
      lookupCount: 2,
      lastLookedUpAt: 2000,
      lastBookTitle: "Book A",
      otherBookCount: 0,
    });
  });

  it("Scenario: Unknown book filter gives no words", async () => {
    const id = await uploaded();
    const body = await page(id, "book=nope");
    expect(body.words).toEqual([]);
    expect(body.total).toBe(0);
  });
});
