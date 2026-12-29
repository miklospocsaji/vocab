# Proposal

## Why

The trajectory page holds the upload, the practice sets, the filters, the translation run and the word table, one below the other, so the user scrolls past everything to reach one thing. The approved design (ADR 0009) gives practising, browsing and uploading a page each. The shared header and the restyled list are in place since the previous change, so the trajectory page is the next step, and later restyling of the word table needs its own page to build on.

## What Changes

- **Three pages** replace the one trajectory page: Practice at `/trajectories/<id>`, Words at `/trajectories/<id>/words` and Upload at `/trajectories/<id>/upload`. The book, the sort and the table's page are in the address of Words. An old address such as `/trajectories/<id>?book=…` opens Practice and ignores the rest.
- **Tabs** to the three pages, in the header from 760px wide and at the bottom of the screen below that, with the current one marked, also for a screen reader.
- **Heading** on all three: "All trajectories" as the link back (instead of "<<<"), the name, the languages (left out when the name already is those) and the totals.
- **Practice**, fully in the design: the sets as a list, "Continue" as the main button of an unfinished set, and a "New set" sheet with buttons that fill in 10, 20 or 30.
- **Upload**, fully in the design: three steps, the file and "Upload", the result, and "See the words" after a successful upload.
- **Words** moves as it is; only its frame and heading follow the design.
- **Empty states** lead on: without words, Practice and Words have "Upload words"; with words but no translation, Practice has "Go to words".
- **Links to a trajectory:** "Upload" in the trajectory list opens Upload, and "Back to the trajectory" after a practice session opens Practice.
- An unknown trajectory shows "Trajectory not found" and "All trajectories", without tabs, on all three addresses.
- **Two leftovers from #69:** the "Account" menu closes when the page changes, and "Save" and "Cancel" in the rename form put the focus back on that row's "Rename".
- Constraints from the issue that later steps must keep:
  - Only the web app changes: no change to the API, the contracts, the database or the infrastructure, and no new dependency.
  - A translation run goes on, and its progress is right, when the user leaves Words and comes back.
  - At 390 × 844 nothing overflows sideways, every control is at least 44px high, and the bottom tabs cover no content.
  - The look follows `docs/design-system.md` ("Frame", "Pages") and the prototype's "Practice", "Words" and "Upload" in `docs/design/`.
- Out of scope:
  - restyling the filters, the translation run and the word table, which a later issue does
  - the practice session and its result, apart from where "Back to the trajectory" leads
  - everything under "Later features" in the design system

### Reasons for the scoping

- **`navigation`:** the tabs are part of the app's frame, and so is the "Account" menu. The minimum height of controls names "<<<" and the single page, so it changes too. The requirement for the tabs also says what each page holds and at which address, because the tabs only make sense with that.
- **`trajectories`:** the heading, the empty and not-found states, "Upload" in the list, the rename form's focus and the run's progress across pages are described there.
- **`practice`:** its "Practice" section becomes the Practice page.
- **`vocab-import`:** the issue does not name it, but it says that an upload refreshes the filters and the table on the same page, keeping the chosen book and sort. That cannot hold on a page of its own, so "Web app uploads on a trajectory's page" is removed and replaced by a requirement for the Upload page. It is not modified in place, because its scenario "Upload keeps book and sort and returns to page 1" no longer applies.
- **`enrichment` does not change:** the issue names it, but its spec describes only the API, the worker and the stack. It never mentions the trajectory page.
- **`auth` does not change:** the content of the "Account" menu stays the same.
- **Requirements that keep their old wording.** A change holds at most 10 deltas, and this one uses all 10. They go to the requirements whose behaviour changes. These keep "the page" or "the trajectory page" although their content moves, because what they demand is the same: "Web app shows the words in a paged table", "Web app filters and sorts the table, kept in the address", "Words show whether they are translated", "Web app starts a translation run", "Web app uploads a vocab.db into a trajectory" and "Practice page shows one word at a time". The new requirement in `navigation` settles which page is meant: the one that holds that content.
- **"Trajectory page has a Practice section" keeps its title** for the same reason: a rename would be an eleventh delta. Its text describes the Practice page.
- **Two similar names:** in the `practice` spec, "practice page" is the page of a running session. The new page is called "a trajectory's Practice page".
- **Complexity: medium**, by the owner's decision. By the definitions in `openspec/config.yaml`, a change to several capabilities is large, and this one touches four, but it has no contract, schema or infrastructure change. The owner rated the previous, similar change medium too.

### Choices the issue leaves open

The owner has reviewed and accepted these.

- **"See the words" and the "Words" tab open Words with all books, the default order and page 1.** The choices live in the address of Words, as the issue asks, and a chosen book could hide the words just added. The browser's Back button still restores them. This gives up today's behaviour of keeping the book and sort after an upload.
- **"See the words" follows every upload the API accepts**, also one with "Nothing new in this file.", as in the prototype.
- **Ticked and opened words are forgotten when the user leaves Words**, since they belong to the page and are not in the address.
- **Practice reads the number of translated words when it is opened.** It does not follow a run that is still going on while it is shown; the progress is on Words.
- **The new set's field is labelled "Name"**, as in the current spec, not "Name (optional)" as in the prototype. The owner decided the same for the "New trajectory" form.
- **The sheet says "Random words from your <n> translated words."**, the prototype's sentence, which contains today's "<n> translated words".
- **Leaving Upload while an upload is running gets no special handling.** The owner has no preference and asked for whatever is easiest to implement. That is to add nothing: no warning, no cancelling of the request, and no "Uploading…" or result message when the user comes back. The API stores the upload completely or not at all, and the same file can be uploaded again, so no data is at risk. No requirement covers this case, so later steps need not build or test anything for it.

## Capabilities

### New Capabilities

### Modified Capabilities

- `navigation`: the three pages of a trajectory with their addresses and tabs, the "Account" menu closing when the page changes, and the minimum height of the controls on the new pages.
- `trajectories`: the shared heading, the empty and not-found states, "Upload" in the list opening the Upload page, the focus after renaming, and a run's progress when the user leaves Words and comes back.
- `practice`: the Practice page with the list of sets, the "New set" sheet and its shortcuts, and the way to Words when nothing is translated.
- `vocab-import`: the Upload page with its three steps, the updated totals and "See the words".

## Impact

- `app/web/src`: the routes, the header, the trajectory page, the practice section, the upload and the rename form in the list, with CSS files beside the pages for what is their own.
- `app/web/test`: the tests of the trajectory page, its table, filters, runs and upload, the practice section, the header, the control heights and the rename form follow the content to its new page.
- Users: a saved address with a book, sort or page opens Practice instead of the table. After an upload, the table is one press away.
- No change to `app/api`, `app/contracts`, `app/domain`, the database or `infra`, and no new dependency.
