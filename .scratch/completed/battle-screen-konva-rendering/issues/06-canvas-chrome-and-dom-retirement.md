# 06: Canvas chrome + DOM retirement

**What to build:** The last DOM pieces of the battle screen move onto the stage and the DOM screen is retired. The end-turn control and event log render as canvas nodes on the chrome layer, anchored to the same corners of the logical stage they occupy today (end turn bottom-right, event log bottom-left, capped at its current entry limit). End turn is enabled exactly when the view-model says the turn can be ended and not locked/targeting, and submits the end-turn intent on click. The targeting hint and battle-over note render as canvas text (the hint is replaced by the aim line in the interaction-animation epic), and the input-locked state is conveyed visually on the hand.

With that, the battle screen's DOM root, its leftover CSS in the page, and the remaining DOM-screen test file are deleted: the page holds only the Konva stage and the connection-status line. Finish with a manual LAN-playtest pass over the whole screen.

**Blocked by:** 02, 03, 04, 05

**Status:** ready-for-human (manual LAN playtest outstanding)

- [x] End-turn control renders bottom-right on the stage, enables/disables per view-model and lock/targeting state, and submits the end-turn intent
- [x] Event log renders bottom-left on the stage, appending one line per played event with the existing cap
- [x] Targeting hint and battle-over note render on the stage
- [x] Input-locked state is visible and all canvas input is ignored while locked
- [x] No battle-screen DOM remains besides the stage container and the connection-status line; stale CSS removed
- [x] Remaining DOM-screen tests deleted; view-model tests untouched and passing
- [ ] Manual LAN playtest on a laptop window: all five regions plus chrome visible, resize keeps everything in view, art loads and falls back once, click-to-play/target/end-turn all work, connection-status still shows
- [x] `pnpm test`, `pnpm run build`, `pnpm run lint` clean

## Notes

- The remaining screen tests stopped being DOM tests: the DOM-only cases (hint and end-turn button queried from the root, the overlay click-to-cancel) are deleted, and `test/battle-screen.test.ts` now drives the screen purely through the fake `BattleStage` port, without jsdom. The end-turn, event-log, notice, and lock behaviour is covered there at the port.
- Chrome sits on its own top layer so the notice draws over the center play area; the backdrop and header moved to a bottom layer. That makes 7 layers, and Konva logs an advisory warning above 5 (it already warned at 6).
- The event log keeps the 50 most recent entries but only draws the ~24 newest that fit its corner. The hand's side margin grew so the hand never sits under the log or End Turn: 6 cards still fit side by side, and 7 or more overlap.
- Beyond the old DOM behaviour: End Turn sends one intent per commit, so a double-click no longer submits twice. Hovering is ignored while locked, but pointer-leave still unhovers a card.
- Checked in headless Chromium using a throwaway fixture page (since deleted): chrome in its corners, hint and battle-over note, End Turn dimmed while targeting or locked, hand dimmed while locked. The live join still fails with "establish a session before joining" (see ticket 03 notes), so the playtest item is still open.

