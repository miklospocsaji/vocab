# Tasks

- [x] 1.1 Sign-in page at every address, and one health call in App
  - Scenarios: Signed-out visitor sees name, health and sign-in button; Sign-in page shows the marked book sentence; Sign-in page is shown at any address; Sign in starts the managed login redirect; Unavailable sign-in disables the button; Sign-in page fits a phone; Signed-out visitor sees no version; Signed-out visitor sees no trajectories
  - Files: app/web/src/App.tsx, app/web/src/Health.tsx, app/web/src/SignInPage.tsx, app/web/src/SignInPage.css, app/web/src/main.tsx
  - Tests: app/web/test/SignInPage.test.tsx, app/web/test/App.test.tsx, app/web/test/Version.test.tsx
  - Notes: `App` calls `useHealth()` once and checks the session before the routes; `TrajectoryRoute` goes. Until 1.2, the signed-in home page keeps its email address, version, health and "Sign out" as they are, fed by the health that `App` holds. `main.tsx` imports the fonts and `design.css` before `App.tsx`; no unit test sees that order.

- [x] 1.2 Header with the Account menu on the signed-in pages
  - Depends on: 1.1
  - Scenarios: Header is on the list and on a trajectory's page; App name links to the list; Practice session has no header; Account menu is closed at first; Account menu opens on a press; Press outside closes the Account menu; Escape closes the Account menu; Header fits a phone; Signed-in user sees email from GET /me; Sign out ends the Cognito session; Signed-in user sees the short commit; Version comes from the existing health call; Version is shown when the database is unavailable; Short commit is shown as it is; No version while the health call runs; No version without a valid health response; Version line fits a phone
  - Files: app/web/src/Header.tsx, app/web/src/Header.css, app/web/src/App.tsx, app/web/src/Trajectories.tsx
  - Tests: app/web/test/Header.test.tsx, app/web/test/App.test.tsx, app/web/test/Version.test.tsx, app/web/test/TrajectoryRunProgress.test.tsx, app/web/test/TrajectorySentences.test.tsx
  - Notes: a layout route holds the header; the practice route stays outside it. The old home page component goes, so `Trajectories.tsx` changes only its `section` to `main` and its `h2` to `h1` here; the restyling is 1.4. `App.test.tsx` ("Expired token is renewed without user action" too) and `Version.test.tsx` press "Account" first. "Run controls fit a phone" and "Trajectory page fits a phone" look inside `main` from now on.

- [x] 1.3 Trajectory page: 44px controls, and the upload proven on that page
  - Depends on: 1.2
  - Scenarios: Trajectory page controls are 44px high on a phone; Practice controls are 44px high on a phone; Upload is disabled until a file is chosen; Upload in progress disables the button; Upload result is shown at the trajectory; Skipped lookups are reported; Nothing new is reported; Upload control fits a phone; Upload on the page shows the same messages; First upload fills an empty page; Later upload updates the totals; Upload keeps book and sort and returns to page 1; Upload that adds only lookups refreshes the page; Upload that adds nothing leaves the table unchanged; Refused upload leaves the table unchanged
  - Files: app/web/src/TrajectoryPage.tsx, app/web/src/Upload.tsx
  - Tests: app/web/test/ControlHeights.test.tsx, app/web/test/Upload.test.tsx, app/web/test/TrajectoryPage.test.tsx, app/web/test/TrajectoryUpload.test.tsx
  - Notes: only the inline minimum heights of "<<<" and the file field are new; the upload and the practice page already behave as the other scenarios say. All of `Upload.test.tsx`, its error scenarios included, moves from the list to the trajectory's page, so that 1.4 can take the upload out of the list.

- [x] 1.4 Trajectory list: restyled rows, empty text and the New trajectory sheet
  - Depends on: 1.2, 1.3
  - Scenarios: Signed-in user sees their trajectories; Upload in a row opens the trajectory's page; List has no file field; Empty list shows a message; Failed list request shows its message; Own language defaults to Hungarian; Created trajectory appears without a reload; Refused create shows the API's message; New trajectory form is beside the list on a wide screen; Trajectory page has the upload controls
  - Files: app/web/src/Trajectories.tsx, app/web/src/Trajectories.css
  - Tests: app/web/test/Trajectories.test.tsx, app/web/test/Trajectories-edit.test.tsx, app/web/test/TrajectoryPage.test.tsx
  - Notes: `loadError` and `createError`, the row's `.line` with "Upload" as a link, and `NameLink` and the use of `Upload` go. The list now always needs a router, so both list test files render it in a `MemoryRouter`; `Trajectories-edit.test.tsx` also stops looking for the languages in a `span`. Rename and delete keep working as today, `window.confirm` included, until 1.5.

- [x] 1.5 Trajectory list: rename form and the delete confirmation in the page
  - Depends on: 1.4
  - Scenarios: Rename saves the new name; Cancel keeps the old name; Refused rename keeps the field open; Delete asks for confirmation; Confirmed delete removes the trajectory from the list; Declined delete keeps the trajectory; Failed delete shows the message and keeps the trajectory; Trajectory screen fits a phone
  - Files: app/web/src/Trajectories.tsx, app/web/src/Trajectories.css
  - Tests: app/web/test/Trajectories-edit.test.tsx
  - Notes: one `mode` per row (`idle`, `renaming`, `deleting`) and `busy`; `window.confirm` and the last inline styles go. Tests also cover the focus: in the name field on "Rename", back on "Delete" after "Cancel", and not on "Yes, delete" when the confirmation opens.

## Not in a task

These files lie outside the paths a task may change, so they are left to the owner:

- `navigation` in the lists of capabilities in `openspec/config.yaml`, `docs/brief.md` (section 3) and `docs/adr/0004-openspec-usage.md`

The unit tests have no layout. Real widths, heights, "beside" and "below", and the order of the built CSS need a look in a browser at 390 × 844 and 1280 × 800.
