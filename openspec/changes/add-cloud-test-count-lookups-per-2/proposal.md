# Proposal

## Why

The app stores when each word was looked up but cannot say on which days of the week the owner reads most. A later screen needs that as a ready-made count. Adding the calculation to the domain first fixes its rules (UTC days, empty days, lookups without a time) before any API or screen depends on them.

The issue describes itself as a throwaway for a cloud test of the factory that is never merged; the behaviour is specified as if it were to ship.

## What Changes

- Add a domain function that takes a `VocabImport` and returns the number of lookups on each weekday, as a list of `{ weekday, count }` from `monday` to `sunday`. All seven are always present, including those with a count of 0.
- A lookup's weekday is the UTC weekday of its `timestamp`.
- The result also says how many lookups have a `null` timestamp. They count under no weekday.
- The function is exported from the domain package's entry point.

Out of scope:

- Any screen, API route or stored data: the issue says the UI comes later.
- Weekdays in the reader's own time zone: the issue asks for UTC.
- Counts per book, language or trajectory, and counts of distinct words: the issue counts every lookup in the import.

## Capabilities

### New Capabilities

### Modified Capabilities

- `vocab-import`: gains weekday counts over a parsed import. It is the affected capability because the input is the import result it defines and the issue places the function beside the importer. `trajectories` is not affected, since nothing is stored, served or shown. Only requirements are added; no existing one changes.

## Impact

- Code: `app/domain/src/vocab-import/`, the domain's entry point `app/domain/src/index.ts`, and domain tests.
- APIs, database, web app, infrastructure and dependencies: none.
- Contracts: none. `VocabImport` is used as it is, with its nullable `timestamp`. The result crosses no API boundary yet, so its type can stay in the domain until a route returns it.
- Complexity: `small`, because it touches one capability with no schema or contract change.
