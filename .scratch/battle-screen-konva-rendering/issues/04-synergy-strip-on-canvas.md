# 04: Synergy strip on canvas

**What to build:** The synergy strip renders on its own layer below the center play area, showing the same content as today from the view-model's synergy slots: each staged slot's owner, card name, colour, and expiry turn, with empty slots shown as placeholders and colour conveyed visually (e.g. slot border/fill). The DOM synergy strip and any DOM tests asserting on it are removed.

**Blocked by:** 02 (Konva stage shell + combatant panels)

**Status:** ready-for-agent

- [ ] Synergy strip renders on its own layer between the center play area and the own-status+ally cluster
- [ ] Staged slots show owner, card name, colour, and expiry turn; empty slots show a placeholder
- [ ] Slot colour is visually distinguishable (red/blue/green)
- [ ] DOM synergy strip and its DOM tests removed
- [ ] Manual: stage a synergy in a LAN playtest and confirm it appears, then expires on the right turn
- [ ] `pnpm test`, `pnpm run build`, `pnpm run lint` clean
