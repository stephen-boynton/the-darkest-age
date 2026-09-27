# 15: Battle panel class presentation

**What to build:** The battle panel shows who each combatant is, using prototype variant B from [Battle panel class presentation](06-battle-panel-class-presentation.md) (branch `prototype/battle-panel-class`, commit `081bad9`, `variantB`).

- **View-model:** panel data resolves, by `classId` from bundled content:
  - the class name;
  - `energyName` (default "Energy");
  - `smallImageUrl: string | null` from `classImageUrl`;
  - the `classPlaceholder` initials and tint.

  The session view adds no resolved presentation fields.
- **Medallion:** a round small-image medallion, about 60px, overhangs the panel's top-left corner. It shows the small image, or a tinted circle with a dark stroke and the initials. A failed load swaps to the placeholder exactly once. The medallion must not collide with the header in the enemy row (the prototype overlaps it by 4px), so shrink the overhang or nudge the medallion.
- **Title block:** the seat name in bold (with "(you)"), and the class name in gold italic on a second line.
- **HP row:** "HP x/y" and "Block n" above a full-width HP bar, which keeps the per-hit tween.
- **Energy:** the energy name, followed by one pip per max energy, filled to the current energy. The energy bar, its tween and its "x/y" text are removed.
- Statuses and the deck/discard footer are unchanged.

**Blocked by:** 12 (Classes drive combatant stats), 14 (Class image placeholder helpers)

**Status:** ready-for-agent

- [ ] View-model tests: panel data carries the class name, `energyName` (with the "Energy" default), `smallImageUrl` (`null` for the roster) and the placeholder initials and tint
- [ ] Each panel shows the medallion (placeholder for every roster class) without colliding with the enemy-row header
- [ ] The class name shows in gold italic under the seat name
- [ ] Energy shows as labelled pips; the energy bar and its text are gone
- [ ] The HP bar is full width and still tweens per hit
- [ ] No Konva tests (ADR 0005); verified by running a coop battle
