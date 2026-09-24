# 04: Synergy strip on canvas

**What to build:** The synergy strip renders on its own layer below the center play area, showing the same content as today from the view-model's synergy slots: each staged slot's owner, card name, colour, and expiry turn, with empty slots shown as placeholders and colour conveyed visually (e.g. slot border/fill). The DOM synergy strip and any DOM tests asserting on it are removed.

**Blocked by:** 02 (Konva stage shell + combatant panels)

**Status:** ready-for-agent

- [x] Synergy strip renders on its own layer between the center play area and the own-status+ally cluster
- [x] Staged slots show owner, card name, colour, and expiry turn; empty slots show a placeholder
- [x] Slot colour is visually distinguishable (red/blue/green)
- [x] DOM synergy strip and its DOM tests removed
- [ ] Manual: stage a synergy in a LAN playtest and confirm it appears, then expires on the right turn
- [x] `pnpm test`, `pnpm run build`, `pnpm run lint` clean

## Completion

- The strip is drawn by `BattleStage.renderSynergyStrip` on its own (non-listening) layer; slot geometry is `synergySlotRect` in `src/client/stage-layout.ts`. Staged slots get a colour-tinted fill and border (red/blue/green; an unknown colour falls back to the plain stroke), empty slots a dashed placeholder.
- There were no DOM synergy-strip tests to remove; the DOM strip and its CSS are gone, and `test/battle-screen.test.ts` now asserts the strip reaches the fake stage.
- Visual check done on a temporary preview page mounting the real Konva stage + screen on fixture data (headless Chromium, 1366x768): four slots (red, blue, empty, green) sit between the center play area and the own cluster. **Not done in a LAN playtest** (staging, then expiry on the right turn), still blocked by the join failure noted in ticket 03.
