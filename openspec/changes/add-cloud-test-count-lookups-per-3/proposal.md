# Proposal

## Why

The app stores when each Kindle lookup happened, but nothing summarises it. The owner wants the UI to show later on which days of the week they read most. That needs one tested definition of "lookups per weekday", covering time zone, empty days and lookups with no time, before any screen is built on it.

The issue is also a throwaway for the factory's cloud test of resuming a work item: it is aborted, resumed and closed on purpose, and is not meant to be merged.

## What Changes

- The domain package gains a pure function that takes a parsed vocab import and returns the number of lookups on each weekday, `monday` to `sunday`, Monday first, always all seven, including those with a count of 0.
- A lookup's weekday is the UTC weekday of its timestamp, as the issue states. The result therefore does not depend on where the code runs. The word table shows dates in the browser's time zone, so a lookup near midnight can count under a different weekday than the date shown there.
- Lookups with no timestamp are counted under no weekday. The result reports how many there were, so the weekday counts and this number always add up to all lookups.
- Out of scope: any UI, API route, stored data or database query for these counts; weekdays in another time zone; counts per book, word or language; any change to parsing, re-import or existing contracts.

## Capabilities

### New Capabilities

### Modified Capabilities

- `vocab-import`: adds counting an import's lookups per weekday. This is the affected capability because the function's input is the import result and the issue places it with the importer's code. The new requirements are all additions; no existing requirement changes.

## Impact

- `app/domain`: a new function in `src/vocab-import/`, exported from the package's entry point (`src/index.ts`), with tests.
- `app/contracts`: no change. The issue asks only for a domain function and its result crosses no API boundary yet; a contract belongs to the later change that serves the counts to the UI.
- No change to the API, web app, database, infrastructure or dependencies.
- Complexity is `small`: one capability, with no schema or contract change.
