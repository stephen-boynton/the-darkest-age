# 04: Center-play card tooltip

**What to build:** Hovering a card in the center-play area (showing what each combatant last played) shows the same full-rules tooltip as hand cards. The played variant of the center-play slot gains a `details` string (empty for unknown cards). The center-play area becomes hover-aware, but stays otherwise non-interactive (no click handlers) so drag-and-drop onto panels is unaffected.

**Blocked by:** 01 — Hand card tooltip — action cards

**Status:** ready-for-agent

- [ ] Test shows `computeCenterPlaySlots` populates `details` for played slots (empty for unknown card)
- [ ] Hovering a played center card shows the tooltip; leaving hides it
- [ ] Tooltip hides when center play redraws
- [ ] Dragging a hand card onto a combatant panel still works with center play hover-aware
- [ ] `pnpm verify` passes; manual check in `pnpm dev`
