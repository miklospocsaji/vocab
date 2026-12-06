# Proposal

## Why

A learner wants to see which books in an import they never looked a word up in, so they know which books the import gives them nothing to practise from. The parsed import already holds books and lookups, but nothing reports the books that no lookup refers to. A small pure function over the parsed import answers this without touching the UI, API or database.

## What Changes

- Add a pure function `booksWithoutLookups(data: VocabImport)` to `@vocab/domain`, exported from `app/domain/src/index.ts`, with tests.
- It returns one entry per book that no lookup names, each holding the book's `bookId` and `title` (the title as stored; a null title stays null).
- A book counts as looked up if at least one lookup names its id; lookups whose book id matches no book in the import are ignored.
- Entries are ordered by `bookId` in ascending UTF-16 code-unit order (plain `a < b` comparison).
- An import with no books gives an empty list; an import with books and no lookups gives every book.
- The input is not modified.
- Out of scope: any UI, API route, database table or migration, and any change to the parser or re-import. No change to the zod contracts in `app/contracts` is proposed (see open questions).

## Capabilities

### New Capabilities

### Modified Capabilities

- `vocab-import`: gains a query over a parsed import that lists the books without lookups. It is the capability that owns the parsed import (books, words, lookups) and its domain functions, so the new function belongs there; no other capability is affected.

## Impact

- Code: a new module in `app/domain/src/vocab-import/` and an added export in `app/domain/src/index.ts`; new tests in `app/domain/test/`.
- Contracts: none; the function reads the existing `VocabImport` type.
- APIs, database, infrastructure, dependencies: none.
- Complexity is `small`: one capability, no schema or contract change.
- Note: the parser rejects lookups with a missing book, so ignoring such lookups only matters for imports built by other means (e.g. tests or combined data); the rule is stated so the function is total over any `VocabImport`.
