# Tasks

- [x] 1.1 Trajectory list: closing the rename form focuses "Rename" again
  - Scenarios: Rename saves the new name; Save puts the focus back on Rename; Cancel keeps the old name; Cancel puts the focus back on Rename; Refused rename keeps the field open; Delete asks for confirmation; Confirmed delete removes the trajectory from the list; Declined delete keeps the trajectory; Failed delete shows the message and keeps the trajectory; Signed-in user sees their trajectories; List has no file field; Empty list shows a message; Failed list request shows its message; Own language defaults to Hungarian; Created trajectory appears without a reload; Refused create shows the API's message; Signed-out visitor sees no trajectories; New trajectory form is beside the list on a wide screen; Trajectory screen fits a phone
  - Files: app/web/src/Trajectories.tsx
  - Tests: app/web/test/Trajectories-edit.test.tsx, app/web/test/Trajectories.test.tsx, app/web/test/App.test.tsx
  - Notes: only the two focus scenarios are new; the others already have passing tests. After a refused name the focus stays in the form. "Upload" keeps its address until 1.4.

- [x] 1.2 Header: the Account menu closes when the page changes
  - Scenarios: App name links to the list; Practice session has no header; Account menu is closed at first; Account menu opens on a press; Press outside closes the Account menu; Escape closes the Account menu; Following the app name with the keyboard closes the Account menu; Browser's Back closes the Account menu; Header fits a phone
  - Files: app/web/src/Header.tsx
  - Tests: app/web/test/Header.test.tsx
  - Notes: compares `useLocation().key` with the previous one during render, with no `key` on the menu. Only the two new "closes" scenarios need code.

- [x] 1.3 Words at its own address, moved out of the trajectory page
  - Scenarios: Old address with a book opens Practice; Progress is shown while a run runs; Progress updates without a reload; Progress is requested at most every three seconds; Result is shown when the run ends; Result is shown after a reload; Refused start shows the API's message; Run controls fit a phone
  - Files: app/web/src/WordsPage.tsx, app/web/src/TrajectoryPage.tsx, app/web/src/App.tsx
  - Tests: app/web/test/TrajectoryPage.test.tsx, app/web/test/TrajectoryRunProgress.test.tsx, app/web/test/TrajectoryRunStart.test.tsx, app/web/test/TrajectoryRunSelection.test.tsx, app/web/test/TrajectoryFilters.test.tsx, app/web/test/TrajectoryTable.test.tsx, app/web/test/TrajectorySentences.test.tsx, app/web/test/TrajectoryTranslate.test.tsx, app/web/test/TrajectoryTranslation.test.tsx, app/web/test/TranslateAgain.test.tsx, app/web/test/TrajectoryUpload.test.tsx, app/web/test/PracticeSectionForm.test.tsx, app/web/test/ControlHeights.test.tsx
  - Notes: `WordsPage` is today's `TrajectoryPage` at `/trajectories/:id/words`, with its logic, markup and inline styles unchanged, without `Upload`, `PracticeSection`, `onUploaded` and `firstTranslations`. `TrajectoryPage` stays at `/trajectories/:id` with the upload, the practice section and the empty message, without the filters, the run and the table, and reads nothing from the query. Until 1.4 both keep their own details request, "<<<", heading, not-found and empty message.
  - Notes on tests: the tests of the table, filters, runs, sentences and translations only change their address to `/words`; their assertions stay. Tests that need two parts of the old page now go from one address to the other: the upload in "Actions are disabled while a run runs" (its scenario is finished in 1.4), the two tests of `PracticeSectionForm.test.tsx` that use the book filter or a run, the word table in `TrajectoryUpload.test.tsx`, and both halves of the control heights. "Upload keeps book and sort and returns to page 1" is gone from the specs, so its test goes.

- [ ] 1.4 One frame for the trajectory: shared details and heading, and Upload at its own address
  - Depends on: 1.1, 1.3
  - Scenarios: Header is on the list and on a trajectory's page; Trajectory name links to its page; Page shows name, languages and totals; Languages are left out when the name already is those; Back link returns to the list; Unknown trajectory page shows not found; Upload in a row opens the trajectory's page; Trajectory page has the upload controls; Upload on the page shows the same messages; Later upload updates the totals; Actions are disabled while a run runs
  - Files: app/web/src/trajectory.ts, app/web/src/Frame.tsx, app/web/src/TrajectoryLayout.tsx, app/web/src/TrajectoryLayout.css, app/web/src/UploadPage.tsx, app/web/src/App.tsx, app/web/src/WordsPage.tsx, app/web/src/TrajectoryPage.tsx, app/web/src/Trajectories.tsx
  - Tests: app/web/test/TrajectoryPage.test.tsx, app/web/test/Header.test.tsx, app/web/test/Trajectories.test.tsx, app/web/test/Upload.test.tsx, app/web/test/TrajectoryUpload.test.tsx, app/web/test/TrajectoryRunProgress.test.tsx, app/web/test/ControlHeights.test.tsx
  - Notes: `useTrajectory`, `useTrajectoryPage` and `trajectoryPath` as in the design, still without `runStartRef` (1.6). `Frame` passes the state down and has no tabs and no scrolling yet (1.5). The layout takes over the heading, loading, not found and error of `WordsPage` and `TrajectoryPage`, which lose their details request; the refresh after a run now reads only the words again. "<<<" is gone everywhere.
  - `UploadPage` is here only today's `Upload` component with `reload` called after every accepted upload; 1.9 gives it its design. `TrajectoryPage` keeps the practice section and the empty message until 1.7.
  - Notes on tests: `Upload.test.tsx` and `TrajectoryUpload.test.tsx` move to `/upload`. An accepted upload that adds nothing now reads the details once more, so the check that no request follows it goes for that case and stays for a refused one. "No tabs" for an unknown trajectory is checked as no navigation named "Trajectory", and has to stay true in 1.5.

- [ ] 1.5 Tabs to Practice, Words and Upload, in the header or at the bottom of a phone screen
  - Depends on: 1.2, 1.4
  - Scenarios: Tabs open the three pages; Current tab is marked; Tabs are in the header on a wide screen; Tabs are at the bottom of a phone screen; Bottom tabs cover no content; Other pages have no trajectory tabs; Following a tab with the keyboard closes the Account menu
  - Files: app/web/src/TrajectoryTabs.tsx, app/web/src/TrajectoryTabs.css, app/web/src/Header.tsx, app/web/src/Header.css, app/web/src/Frame.tsx, app/web/src/TrajectoryLayout.css
  - Tests: app/web/test/TrajectoryTabs.test.tsx, app/web/test/Header.test.tsx, app/web/test/TrajectoryPage.test.tsx, app/web/test/ControlHeights.test.tsx
  - Notes: `tabsFor` is the id until the trajectory turns out to be unknown. Also here: the scroll to the top when the path changes, but not on the browser's Back nor when only the query changes; the layout's bottom padding and the root's scroll padding for the bar.
  - Notes on tests: the width is chosen by stubbing `matchMedia`, and tests of styles add the new CSS files to their lists. The tests also cover the scroll to the top.

- [ ] 1.6 A translation run is followed again after leaving Words
  - Depends on: 1.4, 1.5
  - Scenarios: Progress is right after coming back to Words; Run that ended on another page shows its result
  - Files: app/web/src/trajectory.ts, app/web/src/WordsPage.tsx
  - Tests: app/web/test/TrajectoryRunProgress.test.tsx
  - Notes: adds `runStartRef`: `start` puts its promise there, and opening Words awaits it before reading the latest run. The first scenario is also tested with a start that the API answers only after the user has left Words and come back; that is the case that fails without this task.

- [ ] 1.7 Practice page: the list of sets in the design
  - Depends on: 1.4
  - Scenarios: Created set appears first in the list; Practise opens a session on its own page; Unfinished session shows Continue; Continue is the main button of an unfinished set; Back to the trajectory opens Practice; Delete asks for confirmation in the page; Confirmed delete removes the set; Cancelled delete keeps the set
  - Files: app/web/src/PracticeSetsPage.tsx, app/web/src/App.tsx, app/web/src/PracticeSection.tsx (removed), app/web/src/TrajectoryPage.tsx (removed)
  - Tests: app/web/test/PracticeSectionSets.test.tsx, app/web/test/PracticeSectionForm.test.tsx, app/web/test/PracticeResult.test.tsx
  - Notes: `PracticeSetsPage` takes over the logic of `PracticeSection` without `refreshKey`, in the layout `.two`: "Practice sets" with `PracticeSetItem` as `.items` and `.ask`, and the form in a `.sheet` titled "New set". The form's fields and wording, and the plain "No words yet. Upload a Kindle vocab.db first.", stay as they are until 1.8. Tests that find the section by its old heading "Practice" change; "Cancel" focuses "Delete" again.

- [ ] 1.8 New set sheet with shortcuts, and the empty states that lead on
  - Depends on: 1.5, 1.7
  - Scenarios: Form is disabled without translated words; Go to words opens the Words page; Form says how many words there are to choose from; Number of words to choose from ignores the book filter; Form follows new translations without a reload; Shortcut fills in the number of words; Shortcut above the number of translated words is disabled; Practice page without sets says so; Too many words shows a message; Practice section fits a phone; Page without words shows the empty message; Upload words opens the Upload page
  - Files: app/web/src/PracticeSetsPage.tsx, app/web/src/WordsPage.tsx
  - Tests: app/web/test/PracticeSectionForm.test.tsx, app/web/test/PracticeSectionSets.test.tsx, app/web/test/TrajectoryPage.test.tsx
  - Notes: the list's five states in the design's order, and on Words only the empty message and "Upload words" without stored words. Neither page shows "No words yet" while the details are read again.

- [ ] 1.9 Upload page in the design, with "See the words", and the checks across all three pages
  - Depends on: 1.4, 1.5, 1.8
  - Scenarios: Upload page shows the three steps; First upload fills an empty page; See the words opens Words with the new data; Upload that adds only lookups refreshes the page; Upload that adds nothing leaves the table unchanged; Refused upload leaves the table unchanged; Each page holds only its own content; Trajectory page controls are 44px high on a phone; Practice controls are 44px high on a phone; Trajectory page fits a phone
  - Files: app/web/src/UploadPage.tsx, app/web/src/UploadPage.css, app/web/src/Upload.tsx (removed)
  - Tests: app/web/test/TrajectoryUpload.test.tsx, app/web/test/Upload.test.tsx, app/web/test/TrajectoryPage.test.tsx, app/web/test/ControlHeights.test.tsx, app/web/test/TrajectorySentences.test.tsx
  - Notes: `UploadPage` takes over the sending, the size check, the messages and `uploadResultText`, as one state. Choosing another file or sending again takes the result and "See the words" away. Tests of styles add `UploadPage.css` to their lists.

## Not in a task

The unit tests have no layout. Real widths, wrapping, scrolling and the bottom tabs over the end of each page need a look in a browser at 390 × 844 and at 760px and wider.
