# 02: Konva stage shell + combatant panels

**What to build:** The tracer bullet that fixes the viewport-overflow bug. The battle screen gains a `Konva.Stage` at a fixed logical resolution, scaled uniformly to the largest size that fits the window (letterboxed on aspect mismatch) and rescaled on resize — the scaling math isolated in one place. One `Konva.Layer` per region (enemy row, center play area, synergy strip, own-status+ally cluster, hand) plus a chrome layer is created up front, even if most are empty for now.

The turn header moves onto the stage as canvas text, retiring the client bootstrap's hand-rolled per-frame canvas loop. The enemy row (up to 4 slots, left-to-right, top) and the own-status+ally cluster (above the hand; coop ally beside own status) render from the view-model's combatant panels using its existing region split: name, own marker, HP, block, energy, statuses, and deck/discard counts as small numeric text near each status display. Floats from visual-effect requests render as static canvas text on their target panel and clear on the next commit (tweens come in the interaction-animation epic).

Click interaction is ported, not redesigned: while targeting, clicking a combatant panel chooses it via the view-model's target-choice transition, and clicking anywhere else on the stage (outside the hand) cancels. The connection-status line stays a plain DOM element overlaid on the canvas. DOM panel regions and the DOM-screen tests that assert on them are removed. Other regions (synergy strip, hand, end turn, event log) may remain DOM overlays until their own tickets land.

**Blocked by:** 01 (Split view-model tests from DOM screen tests)

**Status:** ready-for-agent

- [ ] Konva added as a runtime dependency; no `canvas`/`skia-canvas` native dependency added
- [ ] Stage renders at a fixed logical resolution, uniformly scaled and letterboxed to the window, and rescales on window resize
- [ ] One layer per region plus a chrome layer exists
- [ ] Turn header (turn number, active combatant, remaining time) renders on the stage and ticks between commits; the old raw canvas loop is gone
- [ ] Enemy row shows up to 4 slots left-to-right; own-status+ally cluster shows own status with the coop ally beside it; split matches the view-model's panel regions
- [ ] Each panel shows HP, block, energy, statuses, and deck/discard counts
- [ ] Damage/effect floats appear on the target panel and clear on the next commit
- [ ] Click-to-target and click-elsewhere-to-cancel work during targeting
- [ ] Connection-status line still displays as DOM over the canvas
- [ ] DOM panel regions and their DOM tests removed
- [ ] Manual: on a laptop-sized browser window, all panels are visible; resizing keeps them in view
- [ ] `pnpm test`, `pnpm run build`, `pnpm run lint` clean
