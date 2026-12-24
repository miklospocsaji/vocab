## ADDED Requirements

### Requirement: Lookups are counted per weekday
Given an import result, the domain package SHALL return a list of `{ weekday, count }` entries holding the number of lookups on each weekday. The list SHALL always hold all seven weekdays, named `monday` to `sunday`, Monday first, including those with a count of 0. A lookup's weekday SHALL be the UTC weekday of its timestamp, whatever the time zone of the running process.

#### Scenario: Lookups are counted under their weekday
- **WHEN** an import holds lookups at 2021-03-01T10:00:00Z, 2021-03-08T10:00:00Z and 2021-03-03T10:00:00Z
- **THEN** the list is `monday` 2, `tuesday` 0, `wednesday` 1, `thursday` 0, `friday` 0, `saturday` 0 and `sunday` 0, in that order

#### Scenario: Weekday changes at midnight UTC
- **WHEN** an import holds one lookup at 2021-03-07T23:59:59.999Z and one at 2021-03-08T00:00:00.000Z
- **THEN** `sunday` has a count of 1, `monday` has a count of 1 and every other weekday has a count of 0

#### Scenario: Process time zone does not change the weekday
- **WHEN** the process's time zone is America/New_York and an import holds one lookup at 2021-03-01T02:00:00Z
- **THEN** `monday` has a count of 1 and `sunday` has a count of 0

#### Scenario: Import without lookups gives seven zero counts
- **WHEN** an import holds no lookups
- **THEN** the list holds all seven weekdays, Monday first, each with a count of 0, and the number of lookups without a timestamp is 0

### Requirement: Lookups without a timestamp are reported separately
A lookup whose timestamp is `null` SHALL NOT be counted under any weekday. The result SHALL also hold the number of such lookups. A timestamp of 0 is a time like any other and SHALL be counted under its weekday.

#### Scenario: Null timestamp is counted under no weekday
- **WHEN** an import holds one lookup at 2021-03-01T10:00:00Z and two lookups whose timestamp is `null`
- **THEN** `monday` has a count of 1, every other weekday has a count of 0, and the number of lookups without a timestamp is 2

#### Scenario: Timestamp of zero is counted as a Thursday
- **WHEN** an import holds one lookup whose timestamp is 0, which is 1970-01-01T00:00:00Z
- **THEN** `thursday` has a count of 1 and the number of lookups without a timestamp is 0

### Requirement: Weekday counting is a pure domain export
The weekday count function SHALL be exported from `app/domain/src/index.ts`. It SHALL depend only on the import result it is given and SHALL NOT modify it.

#### Scenario: Weekday counts of the fixture cover every lookup
- **WHEN** a test imports the parse and weekday count functions from the domain package entry point and counts the import parsed from `app/fixtures/vocab.db`
- **THEN** the seven weekday counts plus the number of lookups without a timestamp add up to 733

#### Scenario: Weekday counting leaves the import unchanged
- **WHEN** the same import is counted twice
- **THEN** both results are equal, and the import equals what it was before counting
