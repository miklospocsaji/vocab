import type { VocabImport } from "../../contracts/src/index.ts";

/** A word looked up at least twice, with its number of lookups across all books. */
export interface RepeatedWord {
  wordId: string;
  word: string | null;
  lookupCount: number;
}

export function repeatedWords(_data: VocabImport): RepeatedWord[] {
  throw new Error("not implemented");
}
