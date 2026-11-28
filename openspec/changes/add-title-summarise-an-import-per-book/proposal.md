# Proposal

## Why

After an import the learner cannot see which books their lookups came from, so they do not know which books the practice words will come from. A per-book summary of an import (how many lookups and how many distinct words per book) answers that. This change adds only the pure domain function that computes the summary, so that later UI or API work can build on a tested foundation.

## What Changes

- Add a pure function `summariseImport(data: VocabImport)` to `@vocab/domain`, exported from the package entry point, that returns one entry per book with at least one lookup.
- Each entry holds the book's id, its title as stored (a null title stays null), the number of lookups in that book, and the number of distinct words looked up in that book (a word looked up several times in the same book counts once).
- Books without lookups are left out; lookups whose book id matches no book in the import are ignored.
- Entries are ordered by most lookups first; ties are broken by title ascending with null titles last, then by book id ascending.
- An import with no lookups gives an empty list.
- Out of scope: any UI, API endpoint, database table or migration, and any change to parsing or re-import. Nothing here is breaking.

## Capabilities

### New Capabilities

### Modified Capabilities

- `vocab-import`: gains a per-book summary of an imported data set. It belongs here because it operates solely on the import result (`VocabImport`) and describes what was imported; it does not involve trajectories, enrichment or practice.

## Impact

- `app/domain`: a new pure function and its unit tests, exported from `app/domain/src/index.ts`.
- `app/contracts`: possibly a new exported type for a summary entry (see open questions); the existing `VocabImport` contract is unchanged.
- No API, web, database, infrastructure or dependency changes.
- Complexity is `small`: one capability, no schema change, and no change to an existing contract. If the owner wants the summary entry as a new zod contract in `app/contracts`, it remains additive and does not alter existing contracts.
- Scoping notes: lookups with an unknown book are ignored rather than raising an error because the issue says so explicitly; the parser already rejects such files, so this only matters for hand-built or combined data. Title tie-breaking is specified as plain ascending string order (by code unit) so the result is deterministic regardless of locale; this is an assumption pending owner confirmation.
