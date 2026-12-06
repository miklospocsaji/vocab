import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { VocabImport } from "../../contracts/src/index.ts";
import * as domain from "../src/index.ts";
import { booksWithoutLookups } from "../src/vocab-import/books-without-lookups.ts";

const book = (id: string, title: string | null = null) => ({
  id,
  title,
  authors: null,
  language: null,
});
const lookup = (id: string, bookId: string) => ({
  id,
  wordId: "en:w",
  bookId,
  usage: null,
  timestamp: null,
});
const imp = (books: VocabImport["books"], lookups: VocabImport["lookups"] = []): VocabImport => ({
  books,
  words: [],
  lookups,
});

describe("booksWithoutLookups", () => {
  it("Scenario: Only books without lookups are returned", () => {
    const result = booksWithoutLookups(
      imp([book("b1"), book("b2"), book("b3")], [lookup("l1", "b2")]),
    );
    expect(result.map((e) => e.bookId)).toEqual(["b1", "b3"]);
  });

  it("Scenario: Entry carries the book id and stored title", () => {
    const result = booksWithoutLookups(imp([book("b1", "Dune")]));
    expect(result).toHaveLength(1);
    expect(result[0]?.bookId).toBe("b1");
    expect(result[0]?.title).toBe("Dune");
  });

  it("Scenario: Null title stays null", () => {
    const result = booksWithoutLookups(imp([book("b1", null)]));
    expect(result).toHaveLength(1);
    expect(result[0]?.title).toBeNull();
  });

  it("Scenario: Lookup for an unknown book is ignored", () => {
    const result = booksWithoutLookups(imp([book("b1")], [lookup("l1", "zz")]));
    expect(result.map((e) => e.bookId)).toEqual(["b1"]);
  });

  it("Scenario: Import with no books gives an empty list", () => {
    expect(booksWithoutLookups(imp([]))).toEqual([]);
  });

  it("Scenario: Import with books and no lookups gives every book", () => {
    const result = booksWithoutLookups(imp([book("b1"), book("b2"), book("b3")]));
    expect(result.map((e) => e.bookId)).toEqual(["b1", "b2", "b3"]);
  });

  it("Scenario: Entries are in code-unit order of book id", () => {
    const result = booksWithoutLookups(imp([book("b"), book("B"), book("a")]));
    expect(result.map((e) => e.bookId)).toEqual(["B", "a", "b"]);
  });

  it("Scenario: Input is unchanged after listing", () => {
    const data = imp([book("c"), book("a"), book("b")], [lookup("l2", "b"), lookup("l1", "zz")]);
    const copy = structuredClone(data);
    booksWithoutLookups(data);
    expect(data).toEqual(copy);
  });

  it("Scenario: Function is usable through the domain entry point", () => {
    const entry = domain as unknown as {
      booksWithoutLookups: (d: VocabImport) => { bookId: string }[];
      parseVocabDb: (path: string) => VocabImport;
    };
    const data = entry.parseVocabDb(resolve(import.meta.dirname, "../../fixtures/vocab.db"));
    const result = entry.booksWithoutLookups(data);
    expect(Array.isArray(result)).toBe(true);
    const bookIds = new Set(data.books.map((b) => b.id));
    const looked = new Set(data.lookups.map((l) => l.bookId));
    for (const e of result) {
      expect(bookIds.has(e.bookId)).toBe(true);
      expect(looked.has(e.bookId)).toBe(false);
    }
  });
});
