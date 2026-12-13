import type { SelectVocabForLanguage, VocabSelection } from "../../../contracts/src/index.ts";

const base = (lang: string | null): string => (lang ? (lang.split(/[-_]/)[0] ?? "").toLowerCase() : "");
const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export const selectVocabForLanguage: SelectVocabForLanguage = (
  parsed,
  foreignLanguage,
): VocabSelection => {
  const target = base(foreignLanguage);
  const matching = new Set<string>();
  for (const b of parsed.books) {
    const l = base(b.language);
    if (l !== "" && l === target) matching.add(b.id);
  }
  const lookups = parsed.lookups.filter((l) => matching.has(l.bookId)).sort(byId);
  const bookIds = new Set(lookups.map((l) => l.bookId));
  const wordIds = new Set(lookups.map((l) => l.wordId));
  return {
    books: parsed.books.filter((b) => bookIds.has(b.id)).sort(byId),
    words: parsed.words.filter((w) => wordIds.has(w.id)).sort(byId),
    lookups,
    lookupsSkipped: parsed.lookups.length - lookups.length,
  };
};
