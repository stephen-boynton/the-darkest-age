# CMS convenience — card stats on hover, edit card in new tab, hand odds, tabbed home

Status: ready-for-agent

## Problem Statement

The CMS home page shows every **Card (canonical)** as a large thumbnail tile at the top of the page. As the card catalog grows, the cards dominate the page and push Classes and Decks below the fold, while Classes and Decks themselves are cramped single-line bullets that are hard to scan.

To see a card's numbers (colour, costs, effects, synergy) the designer has to open the card's editor; thumbnails alone don't say what a card does. In the deck builder there is no way to jump from a card in the pool or the deck composition to that card's editor without losing the deck being edited.

When composing a **Canonical deck**, the designer can't tell how likely a card is to show up in a hand draw. Judging consistency today means running a **Balance run**, which is slow for a quick visual check.

## Solution

- Hovering any card in the CMS (home card list, deck builder pool, deck builder composition) shows a compact raw stat panel: colour, action cost, synergy cost, exhaust, action effects, and for a Synergy card its combo effect, staging conditions, fallback and expiry. Plain terse text, not the game's generated rules wording.
- In the deck builder, every card has a small edit link that opens that card's editor in a new browser tab, so the deck stays open in the original tab. When the designer returns to the deck tab, the CMS refreshes its catalogs so stats and odds reflect the saved edit.
- Each deck composition row shows the chance that at least one copy of the card is in a 4-card hand draw, given the card's copies and the deck size. It updates live as copies are added or removed.
- The home page becomes tabbed — Cards | Classes | Decks, each with its count — and each tab is a roomy, consistent table with search, a create button, and Edit / Delete per row. The active tab and an open card editor are reflected in the URL so refresh and deep links work.

## User Stories

1. As a card designer, I want to hover a card on the home page and see its raw stats, so that I can compare cards without opening each one.
2. As a card designer, I want the hover panel to show colour, action cost and synergy cost, so that I can see what a card costs at a glance.
3. As a card designer, I want the hover panel to flag exhaust, so that I know which cards leave the deck after use.
4. As a card designer, I want each action effect listed with its amount (and duration for statuses and disarm), so that I can read a card's numbers directly.
5. As a card designer, I want a **Roll** shown as die size, **Hit number**, success branch and failure branch, so that I can see a **Chance card**'s outcomes at a glance.
6. As a card designer, I want a Synergy card's **Combo effect**, **Staging conditions**, **Fallback** and expiry shown, so that I can review synergy tuning without opening the editor.
7. As a card designer, I want `selfHpBelow` thresholds shown as a percentage, so that they read naturally.
8. As a card designer, I want the hover panel to appear immediately and not be clipped by scrolling containers, so that it's usable in the deck builder's scrolling pool.
9. As a card designer, I want the hover panel to stay inside the viewport near screen edges, so that it is never cut off.
10. As a card designer, I want the hover panel to vanish when I move the pointer away or scroll, so that it never covers what I'm clicking.
11. As a deck builder, I want the same hover stats on cards in the pool, so that I can pick cards by their numbers.
12. As a deck builder, I want the same hover stats on rows of the deck composition, so that I can review what's already in the deck.
13. As a deck builder, I want an edit link on each pool card, so that I can tweak a card I'm considering.
14. As a deck builder, I want an edit link on each composition row, so that I can tweak a card already in the deck.
15. As a deck builder, I want the edit link to open in a new tab, so that my unsaved deck draft is not lost.
16. As a deck builder, I want clicking the edit link not to add a copy of the card to the deck, so that the link and the add action don't collide.
17. As a deck builder, I want the deck tab to pick up card edits saved in the other tab when I return to it, so that stats and the pool are current.
18. As a deck builder, I want my in-progress deck draft untouched when the catalogs refresh, so that returning to the tab is safe.
19. As a deck builder, I want each composition row to show the chance a card appears in a 4-card hand draw, so that I can balance consistency visually before running a test.
20. As a deck builder, I want that chance to update immediately as I add or remove copies, so that I can see the effect of each change.
21. As a deck builder, I want the chance to account for the total deck size, so that adding filler lowers every other card's odds.
22. As a deck builder, I want the summary bar to state the hand size the odds assume (4), so that the assumption is explicit.
23. As a deck builder, I want a deck of 4 or fewer cards to show 100% for each card present, so that edge cases read sensibly.
24. As a CMS user, I want the home page split into Cards, Classes and Decks tabs with counts, so that no one section dominates.
25. As a CMS user, I want the active tab remembered in the URL, so that refreshing keeps me where I was.
26. As a CMS user, I want a search box on each tab filtering by name or id, so that I can find an entry fast.
27. As a CMS user, I want the create button for each kind (+ New Card, + New Class, + New Deck) on its own tab, so that actions sit next to their list.
28. As a card designer, I want the Cards tab as a table row per card with a small thumbnail, name, id, colour, action/synergy cost, a one-line effect summary and an exhaust badge, so that the list is dense but readable.
29. As a card designer, I want to sort the card table by name or cost, so that I can scan the cost curve.
30. As a CMS user, I want table rows larger and clearer than today's bullets (bigger text, more padding, row hover highlight), so that the lists are easy to navigate.
31. As a CMS user, I want clicking a row to open its editor, plus explicit Edit and Delete buttons, so that both quick and deliberate actions are available.
32. As a class designer, I want the Classes table to show name, id, player/enemy/both label, HP / energy / hand draw and default deck name, so that I keep the details the old list had.
33. As a deck designer, I want the Decks table to show name, id, card count and which classes use it as default, so that the delete guard stays visible before a click.
34. As a CMS user, I want the existing delete confirmations and the list status line kept, so that destructive actions behave as before.
35. As a CMS user, I want a link with a card id (e.g. `?card=attack`) to open that card's editor directly, so that deep links work from anywhere.
36. As a CMS user, I want an unknown card id in the URL to show a "not found" status on the home page, so that a stale link fails clearly.
37. As a CMS user, I want closing the card editor to clear the card from the URL, so that a refresh returns me to the list.

## Implementation Decisions

- **Card stat formatter (new pure module in the CMS lib).** Interface: `cardStatLines(card) → { header, lines }` and `effectSummary(card) → string`, both taking a canonical card. Header: colour, action cost, synergy cost, exhaust. Lines: action effects as `kind amount` (statuses and disarm with `(Nt)` duration); Roll as `roll dS ≥H: <success> | else: <failure>`; Synergy as combo effect + expiry, then `needs:` conditions (`selfHpBelow` as %), then `fallback:`. `effectSummary` is the one-line table form (action effects, else `syn: <combo effect>`). Raw effect kind names are used deliberately — this is not the game's generated rules text.
- **Hover panel component (new).** Wraps any card element via a children snippet; on pointer enter it measures the element and renders the panel with fixed positioning so it escapes `overflow` scrolling containers. Flips horizontally/vertically near viewport edges; hides on pointer leave and scroll; ignores pointer events itself.
- **Hand odds (deck-draft module, next to `deckSummary`).** `handChance(copies, deckSize, handSize = HAND_SIZE)` with `HAND_SIZE = 4`. Hypergeometric "at least one copy": `1 − C(N−k, h) / C(N, h)`, computed as a running product, not factorials. `copies = 0` → 0; `deckSize ≤ handSize` with copies > 0 → 1. Assumes a hand drawn from a freshly shuffled full deck; per the glossary a **Class** draws each turn (no separate opening hand) and has its own hand draw amount — this fixed 4 is a deliberate visual heuristic, not the class value.
- **Deck builder.** Composition rows show `×count · NN%`. Summary bar adds the hand size label. Pool cards and composition rows get the hover panel and an edit link: a real anchor to `?card=<id>` with `target=_blank`, whose click stops propagation so it doesn't add a copy.
- **URL state in the CMS app (no router library).** On mount, after catalogs load, read `card` and `tab` query params: `card` opens the card editor for that id (or sets the list status "Card '<id>' not found"); `tab` selects the home tab. Opening/closing the card editor and switching tabs keep the URL in sync via `history.replaceState`.
- **Refresh on focus.** The app reloads catalogs when the window regains focus. Reload already preserves a dirty Settings draft; card/deck/class editor drafts are independent of reload and stay untouched.
- **Tabbed home.** Tab bar `Cards (n) | Classes (n) | Decks (n)`; each tab has search (name/id) and its create button. "+ New Card" moves out of the header; header keeps Settings, Balance, Deck Builder.
- **Table components (new), extracted out of the app shell:** card table, class table, deck table. Each takes its data plus `onedit` / `ondelete` callbacks; the app keeps ownership of delete flows, sessions and status. Existing test ids (`edit-class-*`, `delete-class-*`, `edit-deck-*`, `delete-deck-*`, `delete-card-*`) are preserved. Card table rows are wrapped in the hover panel and sortable by name / action cost.

## Testing Decisions

- Good tests assert external behaviour — rendered text, links, counts, URL-driven state — not component internals or markup structure.
- **Card stat formatter**: unit tests over representative cards — plain action, status with duration, disarm, Roll with and without a failure branch, Synergy with conditions and fallback, exhaust. Prior art: `card-draft.test.ts`, `canonical-card.test.ts`.
- **Hand odds**: unit tests in the deck-draft tests — 1 of 10 → 40%, 2 of 10 → ~66.7%, 3 of 4 → 100%, 0 copies → 0. Prior art: `deck-draft` / `deckSummary` tests.
- **Deck builder component**: odds text appears and updates after clicking pool cards; edit link has `href="?card=<id>"` and `target="_blank"`; clicking the edit link does not add a copy. Prior art: `DeckBuilder.test.ts`.
- **App**: loading with `?card=<id>` opens that card's editor; `?card=missing` shows the not-found status; switching tabs shows the matching table and existing edit/delete test ids still work. Prior art: `App.test.ts`.
- The hover panel's positioning is verified manually in the dev server (not clipped in the pool's scroll area, flips at edges); a component test only checks the panel appears on pointer enter with the formatter's text.
- `npm test` and `npm run check` in the CMS must pass.

## Out of Scope

- The game's rules-text wording (`describeCardDetails`) in the CMS.
- Using each class's own hand draw amount for the odds, or a hand-size picker (a possible follow-up).
- Odds across multiple turns, reshuffles, or draw effects.
- A client-side router, or URL state for the deck/class editors, Settings or Balance Lab.
- Live cross-tab sync beyond refresh-on-focus.
- Changes to save/delete endpoints or the canonical content contract.

## Further Notes

- The edit-in-new-tab flow relies on the existing optimistic-concurrency hash on save: if two tabs edit the same card, the existing conflict prompt still applies.
- Today's card catalog is small enough that the table needs no pagination.
