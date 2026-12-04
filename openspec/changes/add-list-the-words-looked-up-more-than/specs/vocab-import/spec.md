## ADDED Requirements

### Requirement: Repeated words are listed with their lookup counts
Given an import result, the domain package SHALL return one entry for every word that has at least two lookups across all books. Each entry SHALL hold the word id, the word exactly as stored (null stays null) and the number of that word's lookups. Words with zero or one lookup SHALL be left out.

#### Scenario: Word looked up in several books is counted across books
- **WHEN** an import holds a word with two lookups in one book and one lookup in another book
- **THEN** the result holds one entry for that word with its word id, its word and a lookup count of 3

#### Scenario: Words with fewer than two lookups are left out
- **WHEN** an import holds one word with no lookups, one word with one lookup and one word with two lookups
- **THEN** the result holds only the entry for the word with two lookups

#### Scenario: Null word stays null
- **WHEN** an import holds a word whose stored word is null and which has two lookups
- **THEN** its entry has that word id, a null word and a lookup count of 2

### Requirement: Repeated words are counted by word id only
Lookups SHALL be counted per word id. Two words with different ids SHALL be separate entries even when their text is the same. A lookup whose word id matches no word in the import SHALL be ignored.

#### Scenario: Same text under two ids gives two entries
- **WHEN** an import holds two words with different ids and the same text, each with two lookups
- **THEN** the result holds two entries, one per word id, each with a lookup count of 2

#### Scenario: Lookups of unknown words are ignored
- **WHEN** an import holds three lookups whose word id matches no word in the import
- **THEN** the result holds no entry for that word id

### Requirement: Repeated words are ordered by lookup count
The list SHALL be ordered by lookup count, most first. Entries with equal counts SHALL be ordered by word id in ascending UTF-16 code-unit order, as compared with `<`.

#### Scenario: Most looked-up word comes first
- **WHEN** an import holds a word with two lookups and a word with four lookups
- **THEN** the word with four lookups is the first entry and the word with two lookups the second

#### Scenario: Ties are ordered by word id code units
- **WHEN** an import holds words with ids `en:b`, `en:a` and `en:B`, each with two lookups
- **THEN** the entries are in the order `en:B`, `en:a`, `en:b`

### Requirement: Listing repeated words is pure
Listing repeated words SHALL NOT modify its input, and an import with no lookups SHALL give an empty list. The function SHALL be exported from `app/domain/src/index.ts`.

#### Scenario: Import without lookups gives an empty list
- **WHEN** repeated words are listed for an import with words and books but no lookups
- **THEN** the result is an empty list

#### Scenario: Input is left unchanged
- **WHEN** repeated words are listed for an import holding repeated lookups
- **THEN** the import deep-equals a copy taken before the call

#### Scenario: Repeated words are usable through the domain entry point
- **WHEN** a test imports the repeated-words function from the domain package entry point and calls it with the data parsed from `app/fixtures/vocab.db`
- **THEN** every returned entry has a lookup count of at least 2 and the entries are ordered by count, most first, then by word id
