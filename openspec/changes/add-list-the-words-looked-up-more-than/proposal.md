# Proposal

## Why

The learner wants to see which words they keep looking up on their Kindle, so they know which ones to practise first. Today the importer yields books, words and lookups, but nothing summarises how often each word was looked up. A small, pure domain function over the imported data gives that list and is the base for later practice features, without touching the UI, API or database.

## What Changes

- Add a pure function `repeatedWords(data: VocabImport)` to `@vocab/domain`, exported from the domain package entry point (`app/domain/src/index.ts`).
- It returns one entry per word with at least two lookups, holding the word id, the word as stored (a null word stays null) and the number of lookups of that word across all books.
- Words with zero or one lookup are left out; lookups whose word id matches no word in the import are ignored; words are counted by word id only, so two ids with the same text are two entries.
- The list is ordered by lookup count, most first; ties are ordered by word id in ascending UTF-16 code-unit order.
- An import with no lookups gives an empty list, and the input is never modified.
- Out of scope: any UI, API route, database table or migration, persistence of the result, practice scheduling, and grouping by stem or by text. No contract in `app/contracts` is required by the issue; the result type may live with the function (see open questions).

## Capabilities

### New Capabilities

### Modified Capabilities

- `vocab-import`: gains a requirement set for summarising imported lookups into the list of words looked up more than once. This capability is chosen because the function works only on the import result (`VocabImport`) and lives beside the parser and re-import in the domain package; `practice` has no spec yet and the issue adds no practice behaviour.

## Impact

- Code: a new module in `app/domain/src/` and its export from `app/domain/src/index.ts`; unit tests in `app/domain`.
- APIs, database, infrastructure, web app: none.
- Contracts: `VocabImport` from `app/contracts` is consumed unchanged.
- Dependencies: none.
- Complexity is `small`: one capability, no schema or contract change, one pure function.
