import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { VocabImport } from "../../contracts/src/index.ts";
import { parseVocabDb } from "../src/index.ts";
import * as domain from "../src/index.ts";
import { summariseImport } from "../src/vocab-import/summarise.ts";
import type { BookSummary } from "../src/vocab-import/summarise.ts";

// Read through a loose type so this loads before the entry point exports the function.
const entry = domain as unknown as { summariseImport: (d: VocabImport) => BookSummary[] };

const book = (id: string, title: string | null) => ({
  id,
  title,
  authors: null,
  language: null,
});
const word = (id: string) => ({ id, word: id, stem: null, language: null });
let n = 0;
const lookup = (bookId: string, wordId: string) => ({
  id: `l${String(n++)}`,
  wordId,
  bookId,
  usage: null,
  timestamp: null,
});
const many = (bookId: string, count: number) =>
  Array.from({ length: count }, (_, i) => lookup(bookId, `w${String(i)}`));
const words = (k: number) => Array.from({ length: k }, (_, i) => word(`w${String(i)}`));

describe("summariseImport", () => {
  it("Scenario: Lookups and distinct words are counted per book", () => {
    const data: VocabImport = {
      books: [book("A", "A"), book("B", "B")],
      words: [word("X"), word("Y")],
      lookups: [
        lookup("A", "X"),
        lookup("A", "X"),
        lookup("A", "X"),
        lookup("A", "Y"),
        lookup("B", "X"),
      ],
    };
    expect(summariseImport(data)).toEqual([
      { bookId: "A", title: "A", lookupCount: 4, wordCount: 2 },
      { bookId: "B", title: "B", lookupCount: 1, wordCount: 1 },
    ]);
  });

  it("Scenario: Title is carried over as stored", () => {
    const data: VocabImport = {
      books: [book("a", "Middlemarch"), book("b", null)],
      words: [word("X")],
      lookups: [lookup("a", "X"), lookup("b", "X")],
    };
    const out = summariseImport(data);
    expect(out.find((e) => e.bookId === "a")?.title).toBe("Middlemarch");
    expect(out.find((e) => e.bookId === "b")?.title).toBeNull();
  });

  it("Scenario: Summary leaves the import unchanged", () => {
    const data: VocabImport = {
      books: [book("a", "T"), book("b", null)],
      words: [word("X")],
      lookups: [lookup("a", "X"), lookup("b", "X")],
    };
    const before = structuredClone(data);
    summariseImport(data);
    expect(data).toEqual(before);
  });

  it("Scenario: Summary is usable through the domain entry point", () => {
    const parsed = parseVocabDb(resolve(import.meta.dirname, "../../fixtures/vocab.db"));
    const out = entry.summariseImport(parsed);
    expect(out.reduce((s, e) => s + e.lookupCount, 0)).toBe(733);
    const ids = new Set(parsed.books.map((b) => b.id));
    expect(out.every((e) => ids.has(e.bookId))).toBe(true);
  });

  it("Scenario: Book without lookups is omitted", () => {
    const data: VocabImport = {
      books: [book("a", "A"), book("b", "B")],
      words: [word("X")],
      lookups: [lookup("b", "X")],
    };
    const out = summariseImport(data);
    expect(out).toHaveLength(1);
    expect(out[0]?.bookId).toBe("b");
  });

  it("Scenario: Lookup with an unknown book is ignored", () => {
    const data: VocabImport = {
      books: [book("a", "A")],
      words: [word("X")],
      lookups: [lookup("a", "X"), lookup("a", "X"), lookup("ghost", "X")],
    };
    const out = summariseImport(data);
    expect(out).toHaveLength(1);
    expect(out[0]?.lookupCount).toBe(2);
    expect(out.some((e) => e.bookId === "ghost")).toBe(false);
  });

  it("Scenario: Import without lookups gives an empty summary", () => {
    const data: VocabImport = {
      books: [book("a", "A")],
      words: [word("X")],
      lookups: [],
    };
    expect(summariseImport(data)).toEqual([]);
  });

  it("Scenario: Most lookups come first", () => {
    const data: VocabImport = {
      books: [book("a", "A"), book("b", "B"), book("c", "C")],
      words: words(5),
      lookups: [...many("a", 1), ...many("b", 5), ...many("c", 3)],
    };
    expect(summariseImport(data).map((e) => e.lookupCount)).toEqual([5, 3, 1]);
  });

  it("Scenario: Tie is broken by title with null last", () => {
    const data: VocabImport = {
      books: [book("1", "Beta"), book("2", null), book("3", "Alpha")],
      words: words(2),
      lookups: [...many("1", 2), ...many("2", 2), ...many("3", 2)],
    };
    expect(summariseImport(data).map((e) => e.title)).toEqual(["Alpha", "Beta", null]);
  });

  it("Scenario: Tie on lookups and title is broken by book id", () => {
    const data: VocabImport = {
      books: [book("book-a", "Same"), book("book-b", "Same")],
      words: words(2),
      lookups: [...many("book-b", 2), ...many("book-a", 2)],
    };
    expect(summariseImport(data).map((e) => e.bookId)).toEqual(["book-a", "book-b"]);
  });
});
