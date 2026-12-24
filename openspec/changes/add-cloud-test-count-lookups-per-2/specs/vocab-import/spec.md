## ADDED Requirements

### Requirement: Lookups are counted per weekday
Given an import result, the domain package SHALL return the number of lookups on each weekday as a list of `{ weekday, count }`. The list SHALL always hold the seven weekdays `monday` to `sunday`, Monday first, including those with a count of 0. Every lookup with a timestamp SHALL be counted once, including repeated lookups of one word. The function SHALL be exported from `app/domain/src/index.ts` and SHALL NOT change its input.

#### Scenario: Lookups are counted under their weekday
- **WHEN** an import result with two lookups of the same word on Monday 2024-01-01 and one lookup on Wednesday 2024-01-03 (UTC) is counted
- **THEN** `monday` has a count of 2, `wednesday` has a count of 1, and the other five weekdays have a count of 0

#### Scenario: All weekdays are listed Monday first
- **WHEN** an import result with a single lookup, on a Sunday, is counted
- **THEN** the list holds exactly `monday`, `tuesday`, `wednesday`, `thursday`, `friday`, `saturday` and `sunday`, in that order

#### Scenario: Import without lookups gives zero counts
- **WHEN** an import result with no lookups is counted
- **THEN** the list holds all seven weekdays, each with a count of 0, and the number of lookups without a timestamp is 0

#### Scenario: Weekday counts cover the whole fixture
- **WHEN** `app/fixtures/vocab.db` is parsed and its lookups are counted per weekday, both through the domain package entry point
- **THEN** the seven counts plus the number of lookups without a timestamp add up to 733

#### Scenario: Counting leaves the import unchanged
- **WHEN** the same import result is counted twice
- **THEN** both results are equal, and the import result equals what it was before counting

### Requirement: A lookup's weekday is its UTC weekday
The weekday of a lookup SHALL be the weekday of its timestamp in UTC, whatever time zone the code runs in.

#### Scenario: Day changes at midnight UTC
- **WHEN** an import result with lookups at 2024-01-07T23:59:59.999Z and 2024-01-08T00:00:00.000Z is counted
- **THEN** `sunday` has a count of 1 and `monday` has a count of 1

#### Scenario: Local time zone does not change the weekday
- **WHEN** a lookup at 2024-01-07T23:30:00.000Z is counted while the process's time zone is Europe/Budapest, where it is already Monday
- **THEN** `sunday` has a count of 1 and `monday` has a count of 0

### Requirement: Lookups without a timestamp are counted separately
A lookup whose timestamp is `null` SHALL NOT be counted under any weekday. The result SHALL also hold the number of such lookups, which is 0 when there are none.

#### Scenario: Null timestamps are reported apart
- **WHEN** an import result with one lookup on Friday 2024-01-05 (UTC) and two lookups with a `null` timestamp is counted
- **THEN** `friday` has a count of 1, the other weekdays have a count of 0, and the number of lookups without a timestamp is 2

#### Scenario: Timestamp zero is a real time
- **WHEN** an import result with one lookup whose timestamp is 0 (1970-01-01T00:00:00Z) is counted
- **THEN** `thursday` has a count of 1 and the number of lookups without a timestamp is 0
