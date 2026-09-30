# 02: Session, view and sim wiring

Type: task
Status: resolved
Blocked by: 01

Spec: [Session, server and sim](../spec.md#session-server-and-sim-02)

## What to build

- `BattleView` (`src/session/battle-session.ts`) exposes `initiative`.
- `openingEvents` becomes `[InitiativeRolled, TurnStarted]` for the initial state. `src/session/replay.ts` consumes it unchanged.
- `src/server/room-runtime.ts`: no change expected. Add a test that the turn timer re-arms when the same human acts last in one round and first in the next; the key differs by `turnNumber`.
- `src/sim/balance.ts`: the first mover is `initial.combatants[initial.activeIndex].team`, not `specs[0].team`. Keep the per-seed seat swap. Update the calibration comment in `src/sim/presets.ts` and any summary wording in `src/sim/summary.ts`.

## Acceptance criteria

- [ ] A recorded battle replays to the same state and events, including every `InitiativeRolled`.
- [ ] The view carries `initiative`, and it's identical for every viewer (never redacted).
- [ ] The turn timer re-arms on a double turn.
- [ ] The first mover follows round-1 initiative. `mergeBalanceReports` over split seed ranges is still exact.
- [ ] `pnpm verify` passes, including the balance smoke run.

## Comments

- Implemented. Deviation: `room-runtime.ts` `start()` did need a change. An AI seat can now win round 1, so the opening update runs `playAiTurn()`, arms the timer before sending, and ends the battle if those AI turns decide it (test in `test/room-runtime.test.ts`).
