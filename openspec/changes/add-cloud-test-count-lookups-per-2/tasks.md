# Tasks

- [ ] 1.1 Count a vocab import's lookups per UTC weekday and export the function from the domain
  - Files: `app/domain/src/vocab-import/weekdays.ts`, `app/domain/src/index.ts`
  - Tests: `app/domain/test/weekdays.test.ts`
  - Scenarios:
    - Lookups are counted under their weekday
    - All weekdays are listed Monday first
    - Import without lookups gives zero counts
    - Weekday counts cover the whole fixture
    - Counting leaves the import unchanged
    - Day changes at midnight UTC
    - Local time zone does not change the weekday
    - Null timestamps are reported apart
    - Timestamp zero is a real time
