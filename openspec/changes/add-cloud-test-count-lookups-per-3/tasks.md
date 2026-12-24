# Tasks

- [ ] 1.1 Count an import's lookups per UTC weekday and export the function from the domain package
  - Names, so that the tests and the code agree (the change has no `design.md`): `countLookupsByWeekday(parsed: VocabImport): { weekdays: { weekday, count }[]; withoutTimestamp: number }`. `weekdays` is the list from `monday` to `sunday`; `withoutTimestamp` is the number of lookups whose timestamp is `null`. The types live beside the function; `app/contracts` does not change.
  - Files:
    - `app/domain/src/vocab-import/weekdays.ts` (new)
    - `app/domain/src/index.ts` (exports the function)
  - Tests:
    - `app/domain/test/weekdays.test.ts` (new; imports from `app/domain/src/index.ts`)
  - Scenarios:
    - Lookups are counted under their weekday
    - Weekday changes at midnight UTC
    - Process time zone does not change the weekday
    - Import without lookups gives seven zero counts
    - Null timestamp is counted under no weekday
    - Timestamp of zero is counted as a Thursday
    - Weekday counts of the fixture cover every lookup
    - Weekday counting leaves the import unchanged
