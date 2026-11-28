## ADDED Requirements

### Requirement: Import is summarised per book
The domain package SHALL provide a pure summary function, exported from `app/domain/src/index.ts`, that takes an import result and returns one entry per book that has at least one lookup. Each entry SHALL hold the book id, the book's title as stored (null stays null), the number of lookups in that book, and the number of distinct word ids looked up in that book. The input SHALL NOT be modified.

#### Scenario: Lookups and distinct words are counted per book
- **WHEN** an import has book A with three lookups of word X and one lookup of word Y, and book B with one lookup of word X
- **THEN** the summary holds an entry for A with 4 lookups and 2 words, and an entry for B with 1 lookup and 1 word

#### Scenario: Title is carried over as stored
- **WHEN** an import has one book titled "Middlemarch" and one book with a null title, each with a lookup
- **THEN** the summary entry for the first book has the title "Middlemarch" and the entry for the second book has a null title

#### Scenario: Summary leaves the import unchanged
- **WHEN** an import is summarised
- **THEN** the import's books, words and lookups are deeply equal to what they were before

#### Scenario: Summary is usable through the domain entry point
- **WHEN** a test imports the summary function from the domain package entry point and summarises the data parsed from `app/fixtures/vocab.db`
- **THEN** the entries' lookup counts add up to 733 and every entry's book id matches a book in the parsed data

### Requirement: Books without lookups and unknown books are left out
The summary SHALL omit books that have no lookups. A lookup whose book id matches no book in the import SHALL be ignored and SHALL NOT be counted under any book. An import with no lookups SHALL give an empty summary.

#### Scenario: Book without lookups is omitted
- **WHEN** an import has two books and only one of them has lookups
- **THEN** the summary holds exactly one entry, for the book with lookups

#### Scenario: Lookup with an unknown book is ignored
- **WHEN** an import has one book with two lookups and a further lookup whose book id matches no book
- **THEN** the summary holds exactly one entry, with 2 lookups, and no entry for the unknown book id

#### Scenario: Import without lookups gives an empty summary
- **WHEN** an import with books and words but no lookups is summarised
- **THEN** the summary is an empty list

### Requirement: Summary order is deterministic
The summary SHALL be ordered by number of lookups, descending. Entries with equal lookups SHALL be ordered by title ascending, with null titles after all non-null titles, and entries with equal lookups and equal titles by book id ascending.

#### Scenario: Most lookups come first
- **WHEN** an import has books with 1, 5 and 3 lookups
- **THEN** the summary entries are in the order 5, 3, 1 lookups

#### Scenario: Tie is broken by title with null last
- **WHEN** three books each have 2 lookups, titled "Beta", null and "Alpha"
- **THEN** the summary entries are in the order "Alpha", "Beta", null

#### Scenario: Tie on lookups and title is broken by book id
- **WHEN** two books each have 2 lookups and the same title, with book ids "book-b" and "book-a"
- **THEN** the summary entry for "book-a" comes before the entry for "book-b"
