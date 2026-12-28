# The clickable prototype

The design the owner chose (ADR 0009), as a page with no build step: open `index.html` in a browser. It shows every page of the app and most of its states. [`../design-system.md`](../design-system.md) holds the rules; where the two differ, the rules win.

- **"Go to a page or state…"** jumps to each page and state.
- **"Later features"** shows, in dashed boxes, where features that don't exist yet will go. Don't build them before their own issue asks for them.
- **"Phone"** shows the phone layout in a wide window.

What to read for a page:

| File | What it holds |
| --- | --- |
| `style.css` | All styles. The app's shared part is `app/web/src/design.css`; take a page's own rules from here. |
| `app.js` | The markup: `V.signin`, `V.home`, `V.practice`, `V.session`, `V.result`, `V.words` with `wordsBody` and `openWord`, `V.upload`; `render` holds the header and tabs, `wire` the swipes, and the `keydown` listener the keys. |
| `data.js`, `translations.js` | Sample data only, from the anonymised fixture (ADR 0005), and translations written for the prototype. `data.js` is large: there is no reason to read it. |

It is a picture of the design, not code to copy: it is untyped, builds HTML from strings, keeps everything in memory and simulates the API. It loads its fonts from Google; the app serves its own. The app uses media queries where the prototype uses container queries (`@container`, `cqw`), which it needs only for its "Phone" button. The bar at the top, `#proto`, `#stage`, `.later` and `.tag` are not part of the design.
