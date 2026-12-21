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
  WordLookupsResponse,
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

interface Spec {
  lang: string;
  books: [string, string][];
  words: string[]; // bare word; Kindle id is `<lang>:<word>`
  lookups: [string, string, string, string | null, number][]; // id, word, book, usage, timestamp
}

function file(spec: Spec): Uint8Array {
  return sqliteFile((d) => {
    d.exec("CREATE TABLE BOOK_INFO (id TEXT PRIMARY KEY, title TEXT, authors TEXT, lang TEXT)");
    d.exec("CREATE TABLE WORDS (id TEXT PRIMARY KEY, word TEXT, stem TEXT, lang TEXT)");
    d.exec(
      "CREATE TABLE LOOKUPS (id TEXT PRIMARY KEY, word_key TEXT, book_key TEXT, usage TEXT, timestamp INTEGER)",
    );
    for (const [id, title] of spec.books) {
      d.prepare("INSERT INTO BOOK_INFO VALUES (?, ?, 'A', ?)").run(id, title, spec.lang);
    }
    for (const w of spec.words) {
      d.prepare("INSERT INTO WORDS VALUES (?, ?, ?, ?)").run(`${spec.lang}:${w}`, w, w, spec.lang);
    }
    for (const [id, w, b, usage, ts] of spec.lookups) {
      d.prepare("INSERT INTO LOOKUPS VALUES (?, ?, ?, ?, ?)").run(id, `${spec.lang}:${w}`, b, usage, ts);
    }
  });
}

async function upload(id: string, body: Uint8Array, sub = "s1"): Promise<void> {
  const up = await handleUpload(db, { sub }, { id, body });
  expect(up.statusCode).toBe(200);
}

function lookups(sub: string, id: string, wordId: string, query = "") {
  return handleBrowse(db, { sub }, {
    routeKey: "GET /trajectories/{id}/words/{wordId}/lookups",
    rawPath: `/trajectories/${id}/words/${encodeURIComponent(wordId)}/lookups`,
    rawQueryString: query,
    id,
  });
}

function parse(res: { statusCode: number; body: string }): WordLookupsResponse {
  expect(res.statusCode).toBe(200);
  return WordLookupsResponse.parse(JSON.parse(res.body));
}

function expectRefusal(res: { statusCode: number; body: string }, status: number, message?: string): void {
  expect(res.statusCode).toBe(status);
  const parsed = ApiErrorResponse.parse(JSON.parse(res.body));
  if (message !== undefined) expect(parsed.message).toBe(message);
}

const TWO_BOOKS: Spec = {
  lang: "en",
  books: [
    ["a", "Book A"],
    ["b", "Book B"],
  ],
  words: ["w"],
  lookups: [
    ["l1", "w", "a", "first", 1000],
    ["l2", "w", "b", "second", 3000],
    ["l3", "w", "a", "third", 2000],
  ],
};

describe("handleBrowse: word lookups", () => {
  it("Scenario: Word's lookups are returned newest first", async () => {
    const id = await trajectory("s1");
    await upload(id, fixture("vocab.db"));
    const res = parse(await lookups("s1", id, "en:propulsion"));
    expect(res.lookups).toHaveLength(6);
    for (const l of res.lookups) {
      expect(l.bookTitle).not.toBeNull();
      expect(l.lookedUpAt).not.toBeNull();
    }
    const times = res.lookups.map((l) => l.lookedUpAt ?? 0);
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it("Scenario: Encoded word id with a colon and accented letter", async () => {
    const id = await trajectory("s1", "de");
    await upload(
      id,
      file({
        lang: "de",
        books: [["b", "Buch"]],
        words: ["Bär"],
        lookups: [["l1", "Bär", "b", "Der Bär schläft.", 1000]],
      }),
    );
    const res = await lookups("s1", id, "de:Bär");
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain("%");
    const body = WordLookupsResponse.parse(JSON.parse(res.body));
    expect(body.lookups).toHaveLength(1);
    expect(body.lookups[0]?.sentence).toBe("Der Bär schläft.");
  });

  it("Scenario: Lookups filtered to a book", async () => {
    const id = await trajectory("s1");
    await upload(id, file(TWO_BOOKS));
    const all = parse(await lookups("s1", id, "en:w"));
    expect(all.lookups.map((l) => l.sentence)).toEqual(["second", "third", "first"]);
    const filtered = parse(await lookups("s1", id, "en:w", "book=a"));
    expect(filtered.lookups.map((l) => l.sentence)).toEqual(["third", "first"]);
    expect(filtered.lookups.every((l) => l.bookTitle === "Book A")).toBe(true);
  });

  it("Scenario: Lookup without a sentence has none", async () => {
    const id = await trajectory("s1");
    await upload(
      id,
      file({
        lang: "en",
        books: [["a", "Book A"]],
        words: ["w"],
        lookups: [["l1", "w", "a", null, 1000]],
      }),
    );
    const res = parse(await lookups("s1", id, "en:w"));
    expect(res.lookups).toHaveLength(1);
    expect(res.lookups[0]?.sentence).toBeNull();
  });

  it("Scenario: Unknown word or trajectory lookups get 404", async () => {
    const id = await trajectory("s1");
    await upload(id, fixture("vocab.db"));
    await trajectory("s2");
    expect((await lookups("s1", id, "en:propulsion")).statusCode).toBe(200);
    expectRefusal(await lookups("s1", id, "en:nonexistent"), 404, BROWSE_MESSAGES.wordNotFound);
    expectRefusal(await lookups("s2", id, "en:propulsion"), 404, BROWSE_MESSAGES.trajectoryNotFound);
    expectRefusal(
      await lookups("s1", "00000000-0000-4000-8000-000000000000", "en:propulsion"),
      404,
      BROWSE_MESSAGES.trajectoryNotFound,
    );
    // the detail route still works for the owner
    const detail = await handleBrowse(db, { sub: "s1" }, {
      routeKey: "GET /trajectories/{id}",
      rawPath: `/trajectories/${id}`,
      rawQueryString: "",
      id,
    });
    expect(TrajectoryDetailResponse.parse(JSON.parse(detail.body)).wordCount).toBe(640);
  });
});
