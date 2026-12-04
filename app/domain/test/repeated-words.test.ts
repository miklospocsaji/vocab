import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { VocabImport } from "../../contracts/src/index.ts";
import * as domain from "../src/index.ts";
import { parseVocabDb } from "../src/vocab-import/parse.ts";
import { repeatedWords } from "../src/repeated-words.ts";

const w = (id: string, word: string | null = id.replace("en:", "")) => ({ id, word, stem: null, language: "en" });
const b = (id: string) => ({ id, title: null, authors: null, language: "en" });
let n = 0;
const l = (wordId: string, bookId = "B1") => ({
  id: `L${String(n++)}`,
  wordId,
  bookId,
  usage: null,
  timestamp: null,
});
const many = (wordId: string, k: number, bookId = "B1") => Array.from({ length: k }, () => l(wordId, bookId));
const imp = (words: ReturnType<typeof w>[], lookups: ReturnType<typeof l>[]): VocabImport => ({
  books: [b("B1"), b("B2")],
  words,
  lookups,
});

describe("repeatedWords", () => {
  it("Scenario: Word looked up in several books is counted across books", () => {
    const r = repeatedWords(imp([w("en:a")], [...many("en:a", 2, "B1"), l("en:a", "B2")]));
    expect(r).toEqual([{ wordId: "en:a", word: "a", lookupCount: 3 }]);
  });

  it("Scenario: Words with fewer than two lookups are left out", () => {
    const r = repeatedWords(imp([w("en:a"), w("en:b"), w("en:c")], [l("en:b"), ...many("en:c", 2)]));
    expect(r.map((e) => e.wordId)).toEqual(["en:c"]);
  });

  it("Scenario: Null word stays null", () => {
    const r = repeatedWords(imp([w("en:a", null)], many("en:a", 2)));
    expect(r).toEqual([{ wordId: "en:a", word: null, lookupCount: 2 }]);
  });

  it("Scenario: Same text under two ids gives two entries", () => {
    const r = repeatedWords(imp([w("en:x1", "same"), w("en:x2", "same")], [...many("en:x1", 2), ...many("en:x2", 2)]));
    expect(r).toHaveLength(2);
    expect(r.map((e) => [e.wordId, e.lookupCount])).toEqual([
      ["en:x1", 2],
      ["en:x2", 2],
    ]);
  });

  it("Scenario: Lookups of unknown words are ignored", () => {
    const r = repeatedWords(imp([w("en:a")], many("en:ghost", 3)));
    expect(r.find((e) => e.wordId === "en:ghost")).toBeUndefined();
    expect(r).toEqual([]);
  });

  it("Scenario: Most looked-up word comes first", () => {
    const r = repeatedWords(imp([w("en:a"), w("en:z")], [...many("en:a", 2), ...many("en:z", 4)]));
    expect(r.map((e) => e.wordId)).toEqual(["en:z", "en:a"]);
  });

  it("Scenario: Ties are ordered by word id code units", () => {
    const r = repeatedWords(
      imp([w("en:b"), w("en:a"), w("en:B")], [...many("en:b", 2), ...many("en:a", 2), ...many("en:B", 2)]),
    );
    expect(r.map((e) => e.wordId)).toEqual(["en:B", "en:a", "en:b"]);
  });

  it("Scenario: Import without lookups gives an empty list", () => {
    expect(repeatedWords(imp([w("en:a")], []))).toEqual([]);
  });

  it("Scenario: Input is left unchanged", () => {
    const data = imp([w("en:b"), w("en:a")], [...many("en:b", 3), ...many("en:a", 2)]);
    const copy = structuredClone(data);
    repeatedWords(data);
    expect(data).toEqual(copy);
  });

  it("Scenario: Repeated words are usable through the domain entry point", () => {
    const entry = domain as unknown as { repeatedWords: (d: VocabImport) => ReturnType<typeof repeatedWords> };
    const parsed = parseVocabDb(resolve(import.meta.dirname, "../../fixtures/vocab.db"));
    const r = entry.repeatedWords(parsed);
    expect(r.length).toBeGreaterThan(0);
    for (const e of r) expect(e.lookupCount).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < r.length; i++) {
      const p = r[i - 1];
      const c = r[i];
      if (p === undefined || c === undefined) throw new Error("missing");
      expect(p.lookupCount > c.lookupCount || (p.lookupCount === c.lookupCount && p.wordId < c.wordId)).toBe(true);
    }
  });
});
