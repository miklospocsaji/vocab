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
  - The trajectory page and the practice page keep working and get no restyling. The trajectory page only gains the header, and the height its smaller controls need on a phone.
  - At 390 × 844 nothing overflows sideways, and every control is at least 44px high, on every page.
- Out of scope:
  - splitting or restyling the trajectory page, including its "<<<" link and its upload (beyond their height on a phone), and the trajectory tabs in the header
  - restyling the practice page and its result
  - Cognito's own sign-in page
  - everything under "Later features" in the design system
  - a page for a signed-in user at an address the app does not know, which is blank today
  - returning a visitor to the address they opened after signing in; sign-in still ends at the list

### Reasons for the scoping

- **`navigation` (new, owner decision):** the header is not `auth`: it is the frame that every page shares, and no existing capability covers that. The owner asked for a new capability, "navigation" or something like it, so the header with its "Account" menu is specified there. The minimum height of controls is there too, because it holds for every page.
- **`auth`:** its requirements describe the sign-in screen, the email address, "Sign out" and the version line, which all change place. They stay in `auth`, because what they show and do is still about the account; only their place, the "Account" menu, comes from `navigation`.
- **`trajectories`:** its two web requirements for the list (list and create, rename and delete) describe the page that changes. The requirements for the trajectory's page do not change.
- **`vocab-import`:** the issue names only `auth` and `trajectories`, but this spec demands a file field at each listed trajectory and says "The list keeps its upload". Both contradict the issue, so two requirements change; the owner confirmed that this capability changes as well. The upload's behaviour is the same, only its place is now the trajectory's page alone. "Web app shows upload errors" stays as it is: "at that trajectory" is true on its page.
- **Reworded scenario:** "Upload on the page shows the same messages" compared the page with the list, which has no upload any more. It keeps its title, because a changed requirement must keep all its current scenarios, and now names the messages themselves.
- **`practice` does not change:** its page already must hold no other link, menu or control, which is why the header is left out there. This covers everything at a practice session's address, including "Practice session not found". Its controls already are 44px high.
- **Complexity: medium (owner decision).** The definitions in `openspec/config.yaml` would make it large, because it touches several capabilities, one of them `auth`. The owner rated this change medium. It changes the web app only: no contract, schema or infrastructure, and nothing in how sign-in works.

### Decided by the owner

- **"Upload" in a row is a link that looks like a button**, since it goes to a page and does nothing itself.
- **The label in the form is "Name"**, as in the current spec, not the prototype's "Name (optional)".
- **44px is the minimum height of every clickable control on a phone**, because it is the minimum size of a touch target. This includes links, such as a trajectory's name in the list and "Kindle Vocab" in the header. It also holds on the pages that get no restyling: on the trajectory page, the "<<<" link and the file field have no minimum height today and get one, with no other change to their look.

### Choices the issue leaves open

These are written into the spec as the most reasonable reading. The owner can change any of them.

- **Health calls:** the version and the health come from one call by the header. Opening the menu again makes no further call, which keeps today's rule of no additional request.
- **A refused or failed deletion** shows its message and keeps the trajectory, as today. It is now written down, because the confirmation is new.
- **A list that cannot be loaded** shows the message, as today, and not the empty text. The prototype has this state ("Request failed").
- **While the session is still being checked**, the sign-in page is shown with "Sign in" disabled, as today. The issue does not ask for a loading page.

## Capabilities

### New Capabilities

- `navigation`: the app's frame: the header with "Kindle Vocab" and the "Account" menu on every signed-in page except a practice session, and the minimum height of controls on a phone.

### Modified Capabilities

- `auth`: the restyled sign-in page at every address, and the email address, the version and "Sign out" in the "Account" menu instead of on the home page.
- `trajectories`: the restyled list with "Upload", "Rename" and "Delete" in each row, the "New trajectory" sheet, the new empty text, and the confirmation of a deletion in the page.
- `vocab-import`: the upload's file field, button and messages are on the trajectory's page only, no longer in the list.

## Impact

- `app/web/src`: the app's frame and routes, the sign-in page and the trajectory list, with CSS files beside them for what is their own. The upload component is used on the trajectory page only. On that page, "<<<" and the file field get their minimum height.
- The lists of capabilities in `openspec/config.yaml`, `docs/brief.md` (section 3) and `docs/adr/0004-openspec-usage.md` get `navigation`, as the owner decided. They are changed with this work, because a proposal may only write its own folder.
- `app/web/test`: the tests of the home page, the version line, the list and the upload in the list follow the changed scenarios.
- Users: whoever uploads from the list now takes one more step, to the trajectory's page. The API's health and the version are one press away, in the "Account" menu.
- No change to `app/api`, `app/contracts`, `app/domain`, the database or `infra`, and no new dependency.
