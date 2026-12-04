import type { VocabImport } from "../../contracts/src/index.ts";

/** A word looked up at least twice, with its number of lookups across all books. */
export interface RepeatedWord {
  wordId: string;
  word: string | null;
  lookupCount: number;
}

export function repeatedWords(data: VocabImport): RepeatedWord[] {
  const counts = new Map<string, number>();
  for (const lookup of data.lookups) {
    counts.set(lookup.wordId, (counts.get(lookup.wordId) ?? 0) + 1);
  }
  const result: RepeatedWord[] = [];
  const seen = new Set<string>();
  for (const word of data.words) {
    if (seen.has(word.id)) continue;
    seen.add(word.id);
    const lookupCount = counts.get(word.id) ?? 0;
    if (lookupCount >= 2) result.push({ wordId: word.id, word: word.word, lookupCount });
  }
  return result.sort((a, b) => {
    if (a.lookupCount !== b.lookupCount) return b.lookupCount - a.lookupCount;
    if (a.wordId < b.wordId) return -1;
    return a.wordId > b.wordId ? 1 : 0;
  });
}
