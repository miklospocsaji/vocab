# Proposal

## Why

An upload stores a trajectory's books, words and lookups, but the web app shows only how many rows an upload added. A user cannot see their words or the sentences they met them in. A page per trajectory that lists its words, with paging, a book filter, sorting and each word's sentences, makes the stored data visible. Later enrichment and practice build on it. Real trajectories hold over 2,000 words, and the Data API returns about 1 MB per query (ADR 0007). The database must therefore do the filtering, sorting, counting and paging, not the browser or the Lambda.

## What Changes

- New authorised API routes, each with a contract in `app/contracts`:
  - `GET /trajectories/{id}` returns the trajectory, its totals and its books with their word counts.
  - `GET /trajectories/{id}/words` returns one page of 25 words, filtered by book and sorted, with the total.
  - `GET /trajectories/{id}/words/{wordId}/lookups` returns a word's lookups, newest first.
  - Another user's trajectory or an unknown id gets 404 "Trajectory not found", as uploads do today.
  - A page past the last page gets 400, as an invalid page or sort does. Page 1 is always valid, even with no matching words.
- The database does the filtering, sorting, counting and paging. A new migration may add an index. No new table, dependency or AWS resource type is added.
- In the web app, each trajectory name in the list links to a new page, `/trajectories/<id>`. The page has a link "<<<" back to the list, the name, the languages and the totals ("4 books, 640 words, 733 lookups"). It shows an empty message for a trajectory without words and "Trajectory not found" for another user's trajectory or an unknown id.
- The page has a table of words. Each row shows the word (with its stem when that differs, ignoring case), the number of lookups, the date of the last lookup (YYYY-MM-DD, in the browser's time zone), and that lookup's book with "+n more" for other books. The table has 25 rows per page, with "Previous", "Next" and "Page p of n".
  - The book filter offers "All books" and each book, with word counts. With a book chosen, counts and dates cover that book only.
  - The sort offers "Last looked up" (the default), "Most lookups" and "A to Z". Ties always resolve the same way.
  - The book, sort and page are kept in the address, so a reload and the browser's Back button restore them.
  - When the API answers 400 for the table (for example an address with a page past the last page or an unknown sort), the page shows the API's message instead of the table.
- Opening a row shows the word's sentences, newest first, each with its book and its date and time (YYYY-MM-DD HH:MM:SS, in the browser's time zone). "No sentence stored" is shown for lookups without a sentence.
- The page has the same upload as the list, reusing the existing upload component. An upload that added at least one word or at least one lookup refreshes the totals, the filter and the table without a reload. The chosen book and sort stay, and the table goes to page 1. The list keeps its upload, and the upload API does not change.
- The page fits a phone (390 × 844, touch).
- Out of scope: searching words; marking words as known or ignored; translations and examples; grouping word forms (for example "commodity" and "commodities" stay separate rows, as the Kindle stores them); editing or deleting words; styling.

## Capabilities

### New Capabilities

### Modified Capabilities

- `trajectories`: adds the trajectory detail, word list and word lookups API routes, and the trajectory page with its totals, word table, filter, sort, paging, address state and sentences. The issue places the page, the table and the sentences in this capability.
- `vocab-import`: adds the upload on the trajectory page and the refresh after an upload. The issue places the page's upload in this capability, next to the existing upload requirements, which stay unchanged.

Complexity is `large` because the change touches two capabilities (the `openspec/config.yaml` definition), adds three API contracts and routes, and may add an index migration.

Scoping notes:
- The existing requirement "Web app uploads a vocab.db into a trajectory" is left as is, because the list keeps its upload. The page's upload is an ADDED requirement.
- Final tie-breaks use the Kindle word id, and "A to Z" ignores case. The owner accepted this sorting.
- When a book is chosen, a row shows no "+n more", because the issue says counts and dates then cover that book only.
- Owner decisions from the first revision:
  - The three API routes are accepted as proposed.
  - Dates are shown as YYYY-MM-DD, with HH:MM:SS added where needed. The table shows only the date. The sentences show date and time, because one word can be looked up several times a day.
  - The API answers 400 for a page past the last page. Page 1 stays valid with no matching words, so an empty trajectory or an empty book filter still gets 200.
  - The link back to the list reads "<<<".
- Owner decisions from the second revision:
  - "An upload that added something" means one that added at least one word or at least one lookup. An upload that added neither (only skipped lookups, or nothing) leaves the totals, filter and table as they were. This replaces the first revision's "at least one word".
  - Dates and times are shown in the browser's time zone.
  - When the API answers 400 for the table, the page shows the API's message as it sent it, instead of the table. The API's 400 for a page past the end stays.

## Impact

- `app/contracts`: new contracts for the trajectory detail, the word page and a word's lookups.
- `app/api`: three new handlers with database-side filtering, sorting, counting and paging; possibly a new index migration (earlier migrations unchanged).
- `app/web`: a new route `/trajectories/:id`, links from the list, the word table, the sentences view and the reused upload component; encoded Kindle ids (such as `en:abhors`) in addresses and API paths.
- `infra/src/app/**`: three new routes behind the existing JWT authorizer; no new resource type.
- Tests in `app/*/test` and `infra/test`, using the committed fixtures.
- No new dependency. The upload API is unchanged.
