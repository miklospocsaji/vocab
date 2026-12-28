# 0009 Design direction and design system

Status: accepted (2026-12-28, owner decision of that day, after three clickable prototypes)

## Context

The app was built without styles: a few inline ones, no CSS and one long trajectory page. The brief asked for three distinct directions as clickable prototypes before the owner chose one. All three covered the same journey, on desktop and phone:

- **Library:** the books on a shelf, practised one at a time.
- **Sentence:** straight into today's sentence with a word missing; highlighter yellow, large serif type.
- **Quick sort:** a stack of words, swiped left or right.

## Decision

The owner chose a blend, which fits the app's current functions and leaves room for later ones:

- **The look is Sentence's:** its colours, type and plain layout, in a light and a dark theme.
- **Practice is Quick sort's card, changed.** The word is shown alone. Down shows its sentence, before or after the answer. Left means "I don't know" and shows the answer with "Next". Right means "I know" and shows the answer with "I was right" and "I was wrong". Buttons and arrow keys do the same.
- **No grouping by book yet.** The answer says which books the word is in; practice sets stay random words from the whole trajectory.
- **The trajectory page is split** into Practice, Words and Upload, each with its own address.
- **The design is frozen in `docs/design-system.md`,** with the prototype in `docs/design/` and the shared styles in `app/web/src/design.css`. Every later change to the UI follows them. A change of the design changes those files first, by the owner's decision.
- **Plain CSS with custom properties.** Fonts are served by the app, from the `@fontsource-variable` packages (Newsreader and Instrument Sans, both under the Open Font License).

## Alternatives

- **One of the three as it was:** Library needs progress per book and Sentence needs typed answers and grades, none of which the API has; Quick sort needs a status per word.
- **A component library or Tailwind:** a dependency and its conventions for about ten small components.
- **Fonts from Google:** a request to a third party from every visitor, and QA's browser opens only the app's own addresses.

## Consequences

- No API, contract or database change: the answers stay `right`, `wrong` and `dont-know`, and a word's books come from the existing lookups route, with one more request per word.
- The specs of `practice`, `trajectories` and `auth` name today's buttons and layout, so each restyling change updates them.
- The two themes are one set of tokens with `light-dark()`, which Vite's build rewrites for browsers without it.
- Cognito's sign-in page keeps its own look for now; its branding is set in `infra/src/app/`.
- The brief's review that starts from the book sentence is dropped.
