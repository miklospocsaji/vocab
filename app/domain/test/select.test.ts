import { describe, expect, it } from "vitest";
import type { VocabImport } from "../../contracts/src/index.ts";
import { selectVocabForLanguage } from "../src/vocab-import/select.ts";

const book = (id: string, language: string | null) => ({ id, title: id, authors: null, language });
const word = (id: string) => ({ id, word: id, stem: id, language: "en" });
const lookup = (id: string, wordId: string, bookId: string) => ({
  id,
  wordId,
  bookId,
  usage: "u",
  timestamp: 1,
});

describe("selectVocabForLanguage", () => {
  it("Scenario: Regional book language counts as its language", () => {
    const parsed: VocabImport = {
      books: [book("b1", "en-US"), book("b2", "EN-gb")],
      words: [word("w1"), word("w2")],
      lookups: [lookup("l1", "w1", "b1"), lookup("l2", "w2", "b2")],
    };
    const r = selectVocabForLanguage(parsed, "en");
    expect(r.lookups.map((l) => l.id)).toEqual(["l1", "l2"]);
    expect(r.books.map((b) => b.id)).toEqual(["b1", "b2"]);
    expect(r.lookupsSkipped).toBe(0);
  });

  it("Scenario: Book without a language is skipped", () => {
    const parsed: VocabImport = {
      books: [book("b1", "en"), book("b2", null), book("b3", "")],
      words: [word("w1"), word("w2")],
      lookups: [lookup("l1", "w1", "b1"), lookup("l2", "w2", "b2"), lookup("l3", "w2", "b3")],
    };
    const r = selectVocabForLanguage(parsed, "en");
    expect(r.lookups.map((l) => l.id)).toEqual(["l1"]);
    expect(r.lookupsSkipped).toBe(2);
  });

  it("Scenario: Unused books and words are not stored", () => {
    const parsed: VocabImport = {
      books: [book("b1", "en"), book("b2", "de")],
      words: [word("w1"), word("w2"), word("w3")],
      lookups: [lookup("l1", "w1", "b1"), lookup("l2", "w2", "b2"), lookup("l3", "w3", "b2")],
    };
    const r = selectVocabForLanguage(parsed, "en");
    expect(r.books.map((b) => b.id)).toEqual(["b1"]);
    expect(r.words.map((w) => w.id)).toEqual(["w1"]);
    expect(r.lookupsSkipped).toBe(2);
  });
});
