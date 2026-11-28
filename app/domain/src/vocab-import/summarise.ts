import type { VocabImport } from "../../../contracts/src/index.ts";

/** One book of an import with at least one lookup. */
export type BookSummary = {
  bookId: string;
  title: string | null;
  lookupCount: number;
  wordCount: number;
};

export function summariseImport(data: VocabImport): BookSummary[] {
  const acc = new Map<string, { lookups: number; words: Set<string> }>();
  for (const l of data.lookups) {
    let e = acc.get(l.bookId);
    if (!e) {
      e = { lookups: 0, words: new Set() };
      acc.set(l.bookId, e);
    }
    e.lookups++;
    e.words.add(l.wordId);
  }
  const out: BookSummary[] = [];
  for (const b of data.books) {
    const e = acc.get(b.id);
    if (e) {
      out.push({ bookId: b.id, title: b.title, lookupCount: e.lookups, wordCount: e.words.size });
    }
  }
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return out.sort((a, b) => {
    if (a.lookupCount !== b.lookupCount) return b.lookupCount - a.lookupCount;
    if (a.title !== b.title) {
      if (a.title === null) return 1;
      if (b.title === null) return -1;
      return cmp(a.title, b.title);
    }
    return cmp(a.bookId, b.bookId);
  });
}
