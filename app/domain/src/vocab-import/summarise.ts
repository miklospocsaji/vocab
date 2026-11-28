import type { VocabImport } from "../../../contracts/src/index.ts";

/** One book of an import with at least one lookup. */
export type BookSummary = {
  bookId: string;
  title: string | null;
  lookupCount: number;
  wordCount: number;
};

export function summariseImport(_data: VocabImport): BookSummary[] {
  throw new Error("not implemented");
}
