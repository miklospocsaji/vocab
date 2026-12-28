# Proposal

## Why

The owner chose a design direction and froze it as a design system (ADR 0009), but no page uses it yet: the app still shows unstyled forms, a browser dialog and account details mixed into the home page. This first restyling change brings in the frame that every page shares and the two pages a user sees first, sign-in and the trajectory list. The later changes for the trajectory and practice pages build on that frame.

## What Changes

- **Header:** every page for a signed-in user, except a practice session and its result, gets a header with "Kindle Vocab", linking to the trajectory list, and an "Account" menu. The menu holds the email address, "Version: <short commit>", the API's health and "Sign out". These leave the home page itself.
- **Sign-in:** a signed-out visitor sees the same sign-in page at every address: the app's name, a book sentence with its looked-up word marked, one line on what the app does, "Sign in" and the API's health. "Sign-in is not available right now." stays, with "Sign in" disabled.
- **Trajectory list:** each row has the name, the two languages, "Upload", "Rename" and "Delete". "New trajectory" is a sheet beside the list, or below it on a phone. The empty list says what to do next.
- **Upload leaves the list:** "Upload" in a row is now a link to the trajectory's page. The file field, the result and the error messages are only on that page, where they already work today.
- **Delete is confirmed in the page:** a confirmation below the row, which also says what is deleted along with the trajectory, replaces the browser's dialog.
- Constraints from the issue that later steps must keep:
  - Only the web app changes: no change to the API, the contracts, the database or the infrastructure, and no new dependency.
  - The look follows `docs/design-system.md` and the prototype in `docs/design/` (pages "Sign in" and "Trajectories", and their states), with the classes and tokens of `app/web/src/design.css`.
  - The trajectory page and the practice page keep working and get no restyling. The trajectory page only gains the header.
  - At 390 × 844 nothing overflows sideways, and every control is at least 44px high.
- Out of scope:
  - splitting or restyling the trajectory page, including its "<<<" link and its upload, and the trajectory tabs in the header
  - restyling the practice page and its result
  - Cognito's own sign-in page
  - everything under "Later features" in the design system
  - a page for a signed-in user at an address the app does not know, which is blank today
  - returning a visitor to the address they opened after signing in; sign-in still ends at the list

### Reasons for the scoping

- **`auth`:** its requirements describe the sign-in screen, the email address, "Sign out" and the version line, which all change place. The header is a new requirement here because its content is the account's, and there is no capability for the app's frame.
- **`trajectories`:** its two web requirements for the list (list and create, rename and delete) describe the page that changes. The requirements for the trajectory's page do not change.
- **`vocab-import`:** the issue names only `auth` and `trajectories`, but this spec demands a file field at each listed trajectory and says "The list keeps its upload". Both contradict the issue, so two requirements change. The upload's behaviour is the same, only its place is now the trajectory's page alone. "Web app shows upload errors" stays as it is: "at that trajectory" is true on its page.
- **Reworded scenario:** "Upload on the page shows the same messages" compared the page with the list, which has no upload any more. It keeps its title, because a changed requirement must keep all its current scenarios, and now names the messages themselves.
- **`practice` does not change:** its page already must hold no other link, menu or control, which is why the header is left out there. This covers everything at a practice session's address, including "Practice session not found".
- **Complexity: large.** The change is web only, but it touches three capabilities, one of them `auth`, and `openspec/config.yaml` rates several capabilities and anything touching auth as large.

### Choices the issue leaves open

These are written into the spec as the most reasonable reading. The owner can change any of them.

- **"Upload" in a row is a link**, since it goes to a page and does nothing itself. The prototype draws it as a button, and it keeps that look.
- **The label "Name"** in the form stays as the spec has it. The prototype writes "Name (optional)", but the design system says that texts are the specs'.
- **Health calls:** the version and the health come from one call by the header. Opening the menu again makes no further call, which keeps today's rule of no additional request.
- **Phone controls:** a trajectory's name in the list and "Kindle Vocab" in the header count as controls, because they are links to press, so they too are at least 44px high. The trajectory page's own controls are not measured here, because it gets no restyling.
- **A refused or failed deletion** shows its message and keeps the trajectory, as today. It is now written down, because the confirmation is new.
- **A list that cannot be loaded** shows the message, as today, and not the empty text. The prototype has this state ("Request failed").
- **While the session is still being checked**, the sign-in page is shown with "Sign in" disabled, as today. The issue does not ask for a loading page.

## Capabilities

### New Capabilities

### Modified Capabilities

- `auth`: the restyled sign-in page at every address, and a header with an "Account" menu that now holds the email address, the version, the API's health and "Sign out".
- `trajectories`: the restyled list with "Upload", "Rename" and "Delete" in each row, the "New trajectory" sheet, the new empty text, and the confirmation of a deletion in the page.
- `vocab-import`: the upload's file field, button and messages are on the trajectory's page only, no longer in the list.

## Impact

- `app/web/src`: the app's frame and routes, the sign-in page and the trajectory list, with CSS files beside them for what is their own. The upload component is used on the trajectory page only.
- `app/web/test`: the tests of the home page, the version line, the list and the upload in the list follow the changed scenarios.
- Users: whoever uploads from the list now takes one more step, to the trajectory's page. The API's health and the version are one press away, in the "Account" menu.
- No change to `app/api`, `app/contracts`, `app/domain`, the database or `infra`, and no new dependency.
