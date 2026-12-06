## ADDED Requirements

### Requirement: Books without lookups are listed
The domain package SHALL provide a pure function `booksWithoutLookups` that takes a parsed import and returns one entry for every book in it that no lookup names by book id. Each entry SHALL hold the book's `bookId` and its `title` exactly as stored, with a null title kept as null. Lookups whose book id matches no book in the import SHALL be ignored.

#### Scenario: Only books without lookups are returned
- **WHEN** an import holds books `b1`, `b2` and `b3` and lookups that name only `b2`
- **THEN** the result holds exactly the entries for `b1` and `b3`

#### Scenario: Entry carries the book id and stored title
- **WHEN** an import holds a book with id `b1` and title `Dune` and no lookup names `b1`
- **THEN** the result's entry for that book has `bookId` `b1` and `title` `Dune`

#### Scenario: Null title stays null
- **WHEN** an import holds a book with a null title and no lookup names it
- **THEN** the result's entry for that book has a `title` of null

#### Scenario: Lookup for an unknown book is ignored
- **WHEN** an import holds book `b1` with no lookups naming it, and a lookup whose book id `zz` matches no book
- **THEN** the result holds exactly one entry, for `b1`, and no entry for `zz`

#### Scenario: Import with no books gives an empty list
- **WHEN** an import holds no books
- **THEN** the result is an empty list

#### Scenario: Import with books and no lookups gives every book
- **WHEN** an import holds three books and no lookups
- **THEN** the result holds one entry for each of the three books

### Requirement: Books without lookups are ordered by book id
The entries returned by `booksWithoutLookups` SHALL be sorted by `bookId` in ascending UTF-16 code-unit order, regardless of the order of the books in the input.

#### Scenario: Entries are in code-unit order of book id
- **WHEN** an import with no lookups holds books with ids `b`, `B`, `a` in that order
- **THEN** the result's book ids are `B`, `a`, `b` in that order

### Requirement: Listing books without lookups leaves the input unchanged
`booksWithoutLookups` MUST NOT modify the import it is given.

#### Scenario: Input is unchanged after listing
- **WHEN** `booksWithoutLookups` is called on an import whose books are out of id order
- **THEN** the import afterwards deep-equals a copy taken before the call, including the order of its books and lookups

### Requirement: Books-without-lookups function is exported
`booksWithoutLookups` SHALL be exported from `app/domain/src/index.ts`. Its tests SHALL use only the committed fixtures and data they create, never `docs/vocab.db`.

#### Scenario: Function is usable through the domain entry point
- **WHEN** a test imports `booksWithoutLookups` from the domain package entry point and calls it on the data parsed from `app/fixtures/vocab.db`
- **THEN** it returns a list, every entry of which names a book in that data that no lookup in that data names
