# 06: Render and interact with the complete battle canvas

**What to build:** A playable canvas presentation that renders the committed authoritative view and lets the active player choose valid actions, targets, or end their turn.

**Blocked by:** 04: Build the client connection and intent loop; 05: Add the event-batch animator

**Status:** resolved

- [ ] The full-window canvas is rendered at device-pixel-ratio resolution and shows the turn number, active combatant, and remaining turn time.
- [ ] Enemy and ally panels show names, HP, block, energy, statuses, and deck/discard counts; the local seat is visibly distinguished.
- [ ] The synergy strip shows each staged slot's owner, card, colour, and expiry turn.
- [ ] The hand shows card names, canonical art, action and synergy costs, and effect summaries; unavailable rows are disabled with their server-provided reasons.
- [ ] Selecting a card enters targeting mode when multiple living enemy targets are valid, sends the selected intent after a target is chosen, and can be cancelled by tapping elsewhere.
- [ ] An end-turn control is available to the active player and submits the authoritative end-turn intent.
- [ ] Event playback renders recent events and floating damage or effect numbers in order, while the committed board changes only after the animator finishes the batch.
- [ ] Input is ignored during animation, and card art continues to use the existing asset-serving boundary with the defined fallback behavior.
- [ ] Presentation tests cover layout data, action availability, targeting and cancellation, event feedback, animation locking, and art fallback.

## Answer

Implemented the full battle canvas presentation (commits ee3c9ed + bc3eacb).

- `src/client/battle-screen.ts` — headless-testable presentation component: turn header, enemy/ally panels (name, HP, block, energy, statuses, deck/discard; local seat via `data-own` + outline), synergy strip (owner, card, colour, expiry turn = stagedTurn + expiresAfterTurn), hand rows with names, art via the card-view seam, action/synergy costs, effect summaries, disabled rows carrying server reasons, targeting mode (multiple living enemy targets → target selection; tap elsewhere cancels), end-turn control, event log, floating damage/effect numbers (net of block, 'blocked' when fully blocked). Input is ignored while the animator holds the presentation lock; every intent leaves through one callback.
- `src/client/main.ts` — wires BattleClient → EventBatchAnimator → BattleScreen; rAF loop draws the turn header on the full-window DPR canvas; remaining turn time ticks between commits via a performance.now deadline.
- `test/battle-screen.test.ts` — 17 presentation tests under jsdom covering layout data, action availability/reasons, targeting and tap-elsewhere cancellation, direct submit for single targets, end turn, event feedback, animation locking, and art fallback.
- `index.html` — presentation CSS for panels/strip/hand/floats/event log.

Status: resolved
