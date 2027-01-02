# Design system

How every page of the web app looks and behaves (ADR 0009). The owner approved it as a clickable prototype, whose source is in [`design/`](design/README.md): read a page's markup and styles there before you build it. Where the two differ, this document wins. The specs in `openspec/specs/` say what the app does and win over both.

## Tokens

Defined in `app/web/src/design.css`, each with a light and a dark value that follow the device's theme. Pages use tokens only, never a literal colour or font.

| Token | Use |
| --- | --- |
| `--ground`, `--ink` | Every page's background, and the text and lines on it |
| `--paper`, `--paper-ink` | What holds a form, an opened word or a practice card, and every field |
| `--quiet`, `--line` | Secondary text on the ground; separating lines |
| `--main`, `--on-main` | The page's one main action, and progress |
| `--know`, `--on-know` | "I know" and "I was right" |
| `--dont`, `--on-dont` | "I don't know", "I was wrong", errors, and the button that confirms a deletion |
| `--mark`, `--mark-paper`, `--mark-ink` | The looked-up word in its sentence, on the ground and on paper |
| `--read` | Newsreader: titles, words, names of trajectories and sets, book sentences |
| `--ui` | Instrument Sans: everything the user operates, tables, messages, translations |
| `--round`, `--soft` | Corners of controls, and of sheets |

Text has a contrast of at least 4.5:1 in both themes. Text is 15px or larger, and 17px by default.

## Components

Classes of `design.css`:

- **Buttons:** `.btn`, with `.main`, `.know`, `.dont` or `.small`. `.link` is a quiet action beside others, such as "Rename" and "Delete".
- **Fields:** `<label class="field">` around its text and its input or select. `.pick` is a select without a visible label, which then has an `aria-label`.
- **Sheet:** `.sheet`, paper on the ground, for forms and an opened word. Lists and text sit directly on the ground.
- **List:** `.items`, with `.line` for a row and `.name` for its title.
- **Messages:** `.msg` for a result, with `role="status"`; `.msg.bad` for an error, with `role="alert"`.
- **Confirmation:** `.ask`, a labelled `role="group"` right below the control that asked, with the confirming button first and "Cancel" second. Never `window.confirm`.
- **Progress:** `.bar` with an `<i>` as wide as the part done. It is `aria-hidden`: text beside it says the same.
- **Layout:** `.page`, `.head`, `.stack`, `.row`, and `.two` for two columns from 760px.

## Rules

1. One main action per page or sheet.
2. Every control is at least 44px high, and nothing overflows sideways at 390px. Long words wrap.
3. Colour never stands alone: every green or red button says what it does.
4. A keyboard reaches everything, with a visible focus ring. Swipes always have buttons that do the same.
5. Motion is short and stops under `prefers-reduced-motion`.
6. A page's own styles go in a CSS file beside it, such as `PracticePage.css`. Class names are global: start a page's own with the page, such as `practice-card`.
7. Texts are the specs', with the straight apostrophe the app uses. An error shows the API's message as it is.

## Frame

- **Header** on every page but sign-in and a practice session: "Kindle Vocab", linking to `/`, and an "Account" menu with the email address, the version, the API's health and "Sign out".
- **Trajectory tabs:** Practice, Words and Upload, as links with `aria-current="page"`. They are in the header from 760px, and a bar at the bottom of the screen below that, clear of the phone's home indicator.

## Pages

| Page | Address | Layout |
| --- | --- | --- |
| Sign-in | any, signed out | The app's name, a large book sentence with its word marked, one line on what the app does, "Sign in", the API's health |
| Trajectories | `/` | The list; beside it (below it on a phone) a "New trajectory" sheet. A row has its name, languages, "Upload", "Rename" and "Delete" |
| Practice | `/trajectories/:id` | Heading; the practice sets; beside them a "New set" sheet with 10, 20 and 30 as shortcuts. An unfinished set has a main "Continue" |
| Words | `/trajectories/:id/words` | Small heading; book filter and sort; translated count with its bar and the three translate actions; the table; paging |
| Upload | `/trajectories/:id/upload` | Small heading; three steps; a sheet with the file and "Upload"; then the result and "See the words" |
| Practice session | `/trajectories/:id/practice/:sessionId` | Below |
| Result | the same, once ended | The result sentence, a bar of right, wrong and don't know, the four counts large, "Back to the trajectory" |

A trajectory's heading has "All trajectories" as the link back, its name, its languages (left out when the name already is those) and its totals. In the word table below 600px, each word is a block, not a row: the word and its number of lookups, then the last lookup, then the book. A book's subtitle, after ": ", is cut in the table and on the practice card; the full title is in the opened word.

**States.** Loading, not found, empty, failed and busy are designed too: the prototype's menu lists them. An empty state says what to do next and has the button for it. A trajectory without words says so on Practice and Words, with a button to Upload.

## Practice session

The screen holds the progress, "End Practice", one card and its buttons; no header and no tabs. The next card's edge shows behind the current one.

| Step | Card | Buttons | Swipe | Key |
| --- | --- | --- | --- | --- |
| Asking | The word alone | "Show the sentence", "I don't know", "I know" | down, left, right | ↓ ← → |
| Said "I know" | "You said you know it. Were you right?", the word, its meaning, its books | "I was wrong", "I was right"; "Show the sentence" until shown | down only | ← → ↓ |
| Said "I don't know" | "You said you don't know it.", the word, its meaning, its books | "Next"; "Show the sentence" until shown | down only | → ↓ |

- **The sentence** is the newest one that isn't blank, with the word marked. Without one, there is no button, swipe or key for it. Once shown, it stays until the next word.
- **A hint** is a sentence shown before the answer. One shown after it is not counted.
- **The books** appear only with the answer, since they could give the word away. If they can't be loaded, the line is left out and practice goes on.
- **A swipe** counts from 120px sideways, or 60px down. The card follows the finger and shows "I know" or "I don't know" on its colour; a shorter one springs back. A card swiped to leave its word, such as with "I was right", doesn't come back: its place holds no word, at most an empty card, until the next word is there. Only if saving fails does it come back, with the message. Text in the card can still be scrolled when it is longer than the card.
- **A held key** counts once. Keys do nothing while an answer is being saved, or when the focus is in a field.

## Later features

The prototype's "Later features" switch shows where these go: words due today, choosing a set's words by book, search, a status per word, example sentences, ignoring a word by swiping up. Leave their place free, but build none of them, and no disabled control for them, before an issue asks for it.
