# 06: Canvas chrome + DOM retirement

**What to build:** The last DOM pieces of the battle screen move onto the stage and the DOM screen is retired. The end-turn control and event log render as canvas nodes on the chrome layer, anchored to the same corners of the logical stage they occupy today (end turn bottom-right, event log bottom-left, capped at its current entry limit). End turn is enabled exactly when the view-model says the turn can be ended and not locked/targeting, and submits the end-turn intent on click. The targeting hint and battle-over note render as canvas text (the hint is replaced by the aim line in the interaction-animation epic), and the input-locked state is conveyed visually on the hand.

With that, the battle screen's DOM root, its leftover CSS in the page, and the remaining DOM-screen test file are deleted: the page holds only the Konva stage and the connection-status line. Finish with a manual LAN-playtest pass over the whole screen.

**Blocked by:** 02, 03, 04, 05

**Status:** ready-for-agent

- [ ] End-turn control renders bottom-right on the stage, enables/disables per view-model and lock/targeting state, and submits the end-turn intent
- [ ] Event log renders bottom-left on the stage, appending one line per played event with the existing cap
- [ ] Targeting hint and battle-over note render on the stage
- [ ] Input-locked state is visible and all canvas input is ignored while locked
- [ ] No battle-screen DOM remains besides the stage container and the connection-status line; stale CSS removed
- [ ] Remaining DOM-screen tests deleted; view-model tests untouched and passing
- [ ] Manual LAN playtest on a laptop window: all five regions plus chrome visible, resize keeps everything in view, art loads and falls back once, click-to-play/target/end-turn all work, connection-status still shows
- [ ] `pnpm test`, `pnpm run build`, `pnpm run lint` clean
