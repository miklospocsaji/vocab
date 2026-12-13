import { PGlite } from "@electric-sql/pglite";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { VocabSelection } from "@vocab/contracts";
import { parseVocabDb, selectVocabForLanguage } from "../../domain/src/index.ts";
import type { Db } from "../src/db/db.ts";
import { createPgliteDb } from "../src/db/pglite.ts";
import { migrate } from "../src/migrate.ts";
import { migrations } from "../src/migrations/index.ts";
import { deleteTrajectory } from "../src/trajectories.ts";
import { storeUpload } from "../src/uploads.ts";

const fixture = (name: string) => fileURLToPath(new URL(`../../fixtures/${name}`, import.meta.url));
const select = (name: string, lang = "en"): VocabSelection =>
  selectVocabForLanguage(parseVocabDb(fixture(name)), lang);

let pglite: PGlite;
let db: Db;
let userId = "";

beforeEach(async () => {
  pglite = await PGlite.create();
  db = createPgliteDb(pglite);
  await migrate(db, migrations, { reset: false });
  const u = await db.query<{ id: string }>(
    "INSERT INTO app.users (sub, email) VALUES ('s1', 'a@example.com') RETURNING id",
  );
  userId = u[0]?.id ?? "";
});

afterEach(async () => {
  await pglite.close();
});

async function newTrajectory(name: string, foreign = "en", own = "hu"): Promise<string> {
  const t = await db.query<{ id: string }>(
    "INSERT INTO app.trajectories (user_id, name, foreign_language, own_language) VALUES (:u::uuid, :n, :f, :o) RETURNING id",
    { u: userId, n: name, f: foreign, o: own },
  );
  return t[0]?.id ?? "";
}

const num = (v: unknown) => (v === null ? null : Number(v));

async function dump(id: string) {
  const books = await db.query(
    "SELECT kindle_id, title, authors, language FROM app.trajectory_books WHERE trajectory_id = :t::uuid",
    { t: id },
  );
  const words = await db.query(
    "SELECT kindle_id, word, stem, language FROM app.trajectory_words WHERE trajectory_id = :t::uuid",
    { t: id },
  );
  const lookups = await db.query(
    "SELECT kindle_id, word_kindle_id, book_kindle_id, usage, looked_up_at FROM app.trajectory_lookups WHERE trajectory_id = :t::uuid",
    { t: id },
  );
  const by = (a: Record<string, unknown>, b: Record<string, unknown>) =>
    String(a.kindle_id) < String(b.kindle_id) ? -1 : 1;
  return {
    books: books.sort(by).map((r) => ({
      id: r.kindle_id,
      title: r.title,
      authors: r.authors,
      language: r.language,
    })),
    words: words.sort(by).map((r) => ({
      id: r.kindle_id,
      word: r.word,
      stem: r.stem,
      language: r.language,
    })),
    lookups: lookups.sort(by).map((r) => ({
      id: r.kindle_id,
      wordId: r.word_kindle_id,
      bookId: r.book_kindle_id,
      usage: r.usage,
      timestamp: num(r.looked_up_at),
    })),
  };
}

const small = (over: Partial<{ title: string; stem: string; usage: string }> = {}): VocabSelection => ({
  books: [
    { id: "b1", title: over.title ?? "T1", authors: "A", language: "en" },
    { id: "b2", title: "T2", authors: null, language: "en-US" },
  ],
  words: [{ id: "en:run", word: "ran", stem: over.stem ?? "run", language: "en" }],
  lookups: [
    { id: "l1", wordId: "en:run", bookId: "b1", usage: over.usage ?? "He ran.", timestamp: 1000 },
    { id: "l2", wordId: "en:run", bookId: "b2", usage: "She ran.", timestamp: 2000 },
    { id: "l3", wordId: "en:run", bookId: "b1", usage: "", timestamp: null },
  ],
  lookupsSkipped: 0,
});

describe("storeUpload", () => {
  it("Scenario: Stored fields equal the file", async () => {
    const id = await newTrajectory("T");
    const sel = select("vocab.db");
    await storeUpload(db, id, sel);
    expect(await dump(id)).toEqual({ books: sel.books, words: sel.words, lookups: sel.lookups });
  });

  it("Scenario: Each lookup keeps its own context", async () => {
    const id = await newTrajectory("T");
    const sel = small();
    const added = await storeUpload(db, id, sel);
    expect(added).toEqual({ booksAdded: 2, wordsAdded: 1, lookupsAdded: 3 });
    const stored = await dump(id);
    expect(stored.lookups).toEqual(sel.lookups);
  });

  it("Scenario: Same file is stored in two trajectories", async () => {
    const a = await newTrajectory("A");
    const b = await newTrajectory("B", "en", "de");
    const sel = select("vocab.db");
    const expected = { booksAdded: 4, wordsAdded: 640, lookupsAdded: 733 };
    expect(await storeUpload(db, a, sel)).toEqual(expected);
    expect(await storeUpload(db, b, sel)).toEqual(expected);
    expect((await dump(a)).lookups).toHaveLength(733);
    expect((await dump(b)).lookups).toHaveLength(733);
  });

  it("Scenario: Newer file adds only the new rows", async () => {
    const id = await newTrajectory("T");
    expect(await storeUpload(db, id, select("vocab-older.db"))).toEqual({
      booksAdded: 4,
      wordsAdded: 492,
      lookupsAdded: 550,
    });
    expect(await storeUpload(db, id, select("vocab.db"))).toEqual({
      booksAdded: 0,
      wordsAdded: 148,
      lookupsAdded: 183,
    });
  });

  it("Scenario: Same file again adds nothing", async () => {
    const id = await newTrajectory("T");
    const sel = select("vocab.db");
    await storeUpload(db, id, sel);
    const before = await dump(id);
    const none = { booksAdded: 0, wordsAdded: 0, lookupsAdded: 0 };
    expect(await storeUpload(db, id, sel)).toEqual(none);
    expect(await storeUpload(db, id, select("vocab-older.db"))).toEqual(none);
    expect(await dump(id)).toEqual(before);
  });

  it("Scenario: Older file changes nothing stored", async () => {
    const id = await newTrajectory("T");
    await storeUpload(db, id, small());
    const before = await dump(id);
    const added = await storeUpload(db, id, small({ title: "New", stem: "other", usage: "Changed." }));
    expect(added).toEqual({ booksAdded: 0, wordsAdded: 0, lookupsAdded: 0 });
    expect(await dump(id)).toEqual(before);
  });

  it("Scenario: Failed store leaves the trajectory unchanged", async () => {
    const id = await newTrajectory("T");
    await storeUpload(db, id, small());
    const before = await dump(id);
    const wrap = (inner: Db): Db => ({
      query: (sql, params) => {
        if (/INSERT\s+INTO\s+app\.trajectory_lookups/i.test(sql)) {
          return Promise.reject(new Error("boom"));
        }
        return inner.query(sql, params);
      },
      transaction: (work) => inner.transaction((tx) => work(wrap(tx))),
    });
    const bigger: VocabSelection = {
      books: [...small().books, { id: "b3", title: "T3", authors: null, language: "en" }],
      words: [...small().words, { id: "en:walk", word: "walk", stem: "walk", language: "en" }],
      lookups: [
        ...small().lookups,
        { id: "l4", wordId: "en:walk", bookId: "b3", usage: "Walk.", timestamp: 5 },
      ],
      lookupsSkipped: 0,
    };
    await expect(storeUpload(wrap(db), id, bigger)).rejects.toThrow();
    expect(await dump(id)).toEqual(before);
  });
});

describe("deleting a trajectory", () => {
  it("Scenario: Delete removes the trajectory's uploaded data", async () => {
    const a = await newTrajectory("A");
    const b = await newTrajectory("B", "en", "de");
    const sel = select("vocab.db");
    await storeUpload(db, a, sel);
    await storeUpload(db, b, sel);
    expect(await deleteTrajectory(db, userId, a)).toBe(true);
    expect(await dump(a)).toEqual({ books: [], words: [], lookups: [] });
    const rest = await dump(b);
    expect(rest.books).toHaveLength(4);
    expect(rest.words).toHaveLength(640);
    expect(rest.lookups).toHaveLength(733);
  });
});
