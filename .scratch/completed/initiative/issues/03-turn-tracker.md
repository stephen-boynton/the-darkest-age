# 03: Turn tracker

Type: task
Status: resolved
Blocked by: 02

Spec: [Turn tracker](../spec.md#turn-tracker-03)

## What to build

- `computeTurnOrder(view, classes)` in `src/client/battle-view-model.ts`. It is pure and returns `{ combatantIndex, name, classId, roll, bonus, total, state }[]` in initiative order:
  - `done`: before the active entry and alive.
  - `active`: the current actor.
  - `upcoming`: after the active entry and alive.
  - `dead`: not alive, anywhere in the order.
- Header text: `Round N — X's turn` (`computeTurnState`).
- A `TRACKER` rect in `src/client/stage-layout.ts`: a vertical column on the left edge, about `{ x: 16, y: 56, width: 84, height: 364 }`.
  - It sits between the header and the synergy strip, above the event log (y 506).
  - It is left of the widest enemy row (x 164 with 4 enemies) and the widest center play row (x 116 with 8 combatants).
  - No existing region moves.
- A Konva column in `src/client/battle-stage.ts`, running top to bottom in initiative order, up to 8 rows of about 44px:
  - A small "Round N" caption heads the column.
  - Each row has a class medallion (reuse the class-image URL and initials-placeholder helpers) with the total beside it.
  - Active: gold ring. Done: dimmed. Dead: greyed and struck.
  - Hover tooltip: name and roll, `Warden — d20 13 + 4 = 17` (signed bonus, `−` for negatives).
- `InitiativeRolled` in the event batch animator refreshes the tracker and adds a log line: `Round 2 — Warden 17, Spider Queen 12, …`.
- Optional: a throwaway `prototype` of 2–3 placements first.

## Acceptance criteria

- [ ] `computeTurnOrder` unit tests cover each state across a round, including a mid-round death.
- [ ] Header test reads `Round N — X's turn`.
- [ ] A `stage-layout` test pins that `TRACKER` doesn't overlap the header, the event log, the synergy strip, `panelRect` for 4 enemies, or `centerPlaySlotRect` for 8 combatants.
- [ ] The tracker reorders at each new round and the log line matches the event.
- [ ] A reconnecting client sees the current round's order.
- [ ] Manual check with the `run` skill: a coop battle against a non-zero-bonus class looks right at the 1600×900 logical size and when scaled down.

## Comments

- Implemented. Rows are 43px (20px caption + 8 rows = 364px). During playback the tracker also updates on `TurnStarted` and `ActorDied`; nobody is active between `InitiativeRolled` and the round's first `TurnStarted`. The manual `run`-skill visual check was not done: vite can't build in the Linux sandbox. Do it on the host.
