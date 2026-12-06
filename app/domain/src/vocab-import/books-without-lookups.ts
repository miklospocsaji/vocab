import type { VocabImport } from "../../../contracts/src/index.ts";

export type BookWithoutLookups = { bookId: string; title: string | null };

export function booksWithoutLookups(_data: VocabImport): BookWithoutLookups[] {
  throw new Error("not implemented");
}
