import type { VocabImport } from "../../../contracts/src/index.ts";

export type BookWithoutLookups = { bookId: string; title: string | null };

export function booksWithoutLookups(data: VocabImport): BookWithoutLookups[] {
  const looked = new Set(data.lookups.map((l) => l.bookId));
  return data.books
    .filter((b) => !looked.has(b.id))
    .map((b) => ({ bookId: b.id, title: b.title }))
    .sort((a, b) => (a.bookId < b.bookId ? -1 : a.bookId > b.bookId ? 1 : 0));
}
