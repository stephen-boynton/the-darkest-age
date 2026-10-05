# 01: Card stat hover in the deck builder

**What to build:** Hovering a card in the deck builder — in the pool or on a composition row — shows a compact raw stat panel: colour, action cost, synergy cost, exhaust, action effects, and for a Synergy card its combo effect, staging conditions, fallback and expiry. Plain terse text using raw effect kind names, not the game's generated rules wording.

This slice builds two reusable pieces that later tickets also use:

- **Card stat formatter** — a pure module in the CMS lib taking a **Card (canonical)**: `cardStatLines(card) → { header, lines }` and `effectSummary(card) → string`.
  - Header: colour, action cost, synergy cost, exhaust.
  - Lines: action effects as `kind amount` (statuses and disarm add an `(Nt)` duration); a **Roll** as `roll dS ≥H: <success> | else: <failure>`; Synergy as the **Combo effect** + expiry, then `needs:` **Staging conditions** (`selfHpBelow` as a percentage), then `fallback:`.
  - `effectSummary` is the one-line table form: the action effects, or else `syn: <combo effect>`.
- **Hover panel component** — wraps any card element through a children snippet. On pointer enter it measures the element and renders the panel with fixed positioning, so it isn't clipped by scrolling containers like the pool. It flips horizontally or vertically near viewport edges, hides on pointer leave and on scroll, and ignores pointer events itself.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Formatter unit tests cover a plain action card, a status with duration, disarm, a Roll with and without a failure branch, a Synergy card with conditions and fallback, and an exhaust card
- [ ] `selfHpBelow` thresholds render as a percentage
- [ ] `effectSummary` returns the action effects, or the combo effect for a Synergy card with no action effects
- [ ] Hovering a pool card or a composition row shows the panel immediately, with the formatter's text (component test checks that the panel appears on pointer enter)
- [ ] Panel disappears on pointer leave and on scroll, and never blocks clicks
- [ ] Manual check in the CMS dev server: panel isn't clipped inside the pool's scroll area and flips at viewport edges
- [ ] `npm test` and `npm run check` pass in the CMS
