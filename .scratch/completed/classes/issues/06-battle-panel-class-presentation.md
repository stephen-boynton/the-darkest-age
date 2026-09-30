# 06: Battle panel class presentation

Type: prototype
Status: resolved
Blocked by: 01

## Question

How does the battle panel (`src/client/battle-stage.ts`, Konva per ADR 0005) show a combatant's class?

- Where the small image (or its placeholder) sits on the panel. Settled in Lobby class selection: the panel uses the small image, and the lobby class card uses the large one.
- How the energy flavor name replaces "Energy" in the label and on the bar.
- Whether the class name shows alongside the combatant name.

## Answer

Resolved by prototype on 2026-09-27. Four variants were tried on the live battle panel. The user picked **B (medallion + pips)**.

Prototype (primary source): branch `prototype/battle-panel-class`, commit `081bad9`. The files are `src/client/battle-panel-prototype.ts` (variant B is `variantB`) and the hook in `src/client/battle-stage.ts`. Run it with `pnpm dev`, start a battle, and add `?variant=B`.

**Layout of the panel (300×150, as prototyped):**
- **Small image as a round medallion** (about 60px) at the top-left, overhanging the panel's corner by about 8px. It shows the class's small image, or a placeholder when there's none. The prototype placeholder is a tinted circle with the class initials; the real placeholder follows whatever fallback Class content schema set.
- **Title block** to the right of the medallion: the seat name in bold (with "(you)" on your own seat), and under it the **class name** on its own line in gold italic. The class name always shows, so the answer to "show it next to the seat name?" is yes, on a second line.
- **HP row:** "HP x/y" on the left and "Block n" on the right, with a **full-width HP bar** under them. The per-hit bar tween from the live-health-bars work carries over, now on the wider bar.
- **Energy as pips, not a bar:** the energy flavour name (`energyName`, default "Energy") is the label, followed by one pip per point of `maxEnergy`, filled up to the current energy. The "x/y" number is dropped because the pips show it, so the energy bar and its tween go away.
- Statuses and the deck/discard footer stay as they are.

**Build notes:**
- The client resolves the class name, `energyName` and small image from bundled content by `classId`, as settled in Rules and session wiring for class stats.
- Pips at 22px spacing fit about 8 before hitting the panel edge. The roster tops out at 3, so there's no overflow rule yet. A class authored with a much larger energy is a later layout concern.
- The medallion overhang has to stay clear of the header in the enemy row (the enemy row starts at y=48, the header ends at 44). The prototype sits at y−8, which overlaps the header by 4px. The build should shrink the overhang or nudge the medallion so they don't collide.
- Drop targeting and floats use the panel group's rect, so the overhanging medallion isn't part of the drop area. That's fine.
