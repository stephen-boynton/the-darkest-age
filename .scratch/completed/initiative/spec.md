Status: resolved

# Initiative

Map: [map.md](map.md) · ADR: 0008 — Initiative is re-rolled each round and stored in battle state (written in [04](issues/04-initiative-docs.md))

## Problem Statement

Turn order is fixed seat order. `changeTurn` (`src/rules/resolve.ts`) walks `activeIndex` up through `combatants`, and a wrap back to a lower index is the round boundary. The same seat always opens the battle and every round runs in the same order. The Class **initiative bonus** is authored in the editor and shown in the lobby, but nothing uses it (`.scratch/classes/map.md`: "stored only"). A fast class and a slow class act at the same point in the round. Players also have nothing on the battle screen that shows who acts next.

## Solution

At the start of every round, each living combatant rolls **initiative**: d20 + its class's `initiativeBonus`, drawn from the battle's seeded `rngState` so replay stays exact. Combatants act in descending total. Ties go to the higher bonus, then to a deterministic RNG tiebreak. The order is re-rolled every round, so a combatant can act last in one round and first in the next (a back-to-back **double turn**). The roll is public. A new `InitiativeRolled` event carries the order and every roll. The battle stage gets a **turn tracker**: class medallions in this round's order, showing the active, finished and dead combatants, with each roll readable.

## User Stories

1. As a player, I want turn order decided each round by initiative, so that battles don't always run in seat order.
2. As a player, I want a class's initiative bonus to make it act earlier on average, so that the stat on the class card means something.
3. As a player, I want the order re-rolled every round, so that the tempo of a battle stays uncertain.
4. As a player, I want a tracker showing this round's order with the active combatant highlighted, so that I know who acts next.
5. As a player, I want to see each combatant's roll ("d20 13 + 4 = 17"), so that I trust the order.
6. As a player, I want finished combatants dimmed and dead ones marked, so that I can read the round at a glance.
7. As a player, I want the log to record each round's initiative ("Round 2 — Warden 17, Spider Queen 12"), so that I can review it.
8. As a player, I want the header to say "Round N", so that the round count isn't confused with a single combatant's turn.
9. As a player, I want a combatant killed mid-round to lose its remaining turn, so that the dead never act.
10. As a player reconnecting mid-battle, I want the tracker to show the current round's order, so that I'm not lost.
11. As a content author, I want the initiative bonus I set on a class to take effect in battle without any other wiring.
12. As a developer, I want a battle replayed from its seed and intents to produce the same initiative every round, so that replay stays exact.
13. As a developer, I want Rules to receive the bonus flat on the combatant spec, so that Rules still never read class content.
14. As a balance tester, I want the first-mover win rate to count the team that actually won round-1 initiative, so that the metric stays true.

## Implementation Decisions

### Rules ([01](issues/01-initiative-rules.md))

- **The bonus arrives flat.** `CombatantSpec` and `Combatant` gain `initiativeBonus: number`. `combatantSpecFor` (`src/content/classes.ts`) copies it from the class. This reverses the Classes decision that "the initiative bonus stays in class content". Rules still read no class content.
- **This round's order lives in battle state.** `BattleState` gains `initiative: InitiativeEntry[]`, where each entry is `{ combatantIndex, roll, bonus, total }`, sorted highest first. Only combatants alive at roll time appear. Keeping it in state means views, reconnects and replay need no extra input (the same reasoning as ADR 0006).
- **One module owns the formula.** New `src/rules/initiative.ts` holds `rollInitiative(state) → { entries, rngState }`, a pure function:
  - For each living combatant in index order: `roll = rollFace(nextRandom(...), 20)`, `total = roll + bonus`.
  - Sort by total desc, then bonus desc, then a tiebreak value drawn from the RNG only for tied groups. The draws happen in a fixed order, so the result is deterministic.
- **New event.** `InitiativeRolled { turnNumber, order: InitiativeEntry[] }` is public and never redacted. It is emitted before the round's first `TurnStarted`.
- **Battle start.** After the deck shuffles, `createBattleFromSpecs` rolls round 1 and sets `activeIndex = initiative[0].combatantIndex`. That combatant gets the opening draw, not always combatant 0.
- **Turn change.** `nextLivingIndex` is replaced:
  - The next actor is the next entry after the active combatant's position in `initiative` whose combatant is still alive. A combatant appears once per round, so its position can be found without an extra field.
  - When no entry is left, the round wraps: `turnNumber++`, then `expiringBlock` is marked as today, then `TURN_BOUNDARY` (slot expiry and fallbacks), then the completion check, and only then the new roll (`InitiativeRolled`). The first entry becomes active and `TurnStarted` fires. Rolling after fallbacks means combatants they kill are not rolled.
  - This replaces the `activeIndex <= previous` wrap test.
- **Double turns are allowed.** Block expiry and slot expiry already key off the round, so no special case is needed. A combatant who goes last and then first runs its TURN_END and then its TURN_START steps back to back.
- **Dying at your own turn start** still passes straight on to the next living entry in the order.
- **Belief state.** `publicSeed` (`src/rules/belief-state.ts`) adds `initiative`, which is public. The Turn planner and the `rules` profile need no change. Planning stops at the planner's own turn end, so a roll made during lookahead uses the belief RNG and never feeds a score.

### Session, server and sim ([02](issues/02-session-view-sim-wiring.md))

- `BattleView` (`src/session/battle-session.ts`) exposes `initiative`. `openingEvents` becomes `[InitiativeRolled, TurnStarted]`, and replay (`src/session/replay.ts`) picks it up from there.
- `src/server/room-runtime.ts`: the turn timer key `battle:turnNumber:activeIndex` stays unique on a double turn, because `turnNumber` differs. No code change; add a test.
- `src/sim/balance.ts`: the first mover is the team of `initial.activeIndex`, not `specs[0].team`. The per-seed seat swap stays: it still varies tiebreaks and RNG. Update the calibration comment in `src/sim/presets.ts`.

### Turn tracker ([03](issues/03-turn-tracker.md))

- `computeTurnOrder(view, classes)` in `src/client/battle-view-model.ts` is pure. It returns one entry per `initiative` entry, `{ combatantIndex, name, classId, roll, bonus, total, state }`, where `state` is `'done' | 'active' | 'upcoming' | 'dead'`.
- The header text becomes `Round N — X's turn`.
- The tracker is a vertical column on the stage's left edge, in space nothing uses today. It is a `TRACKER` rect in `src/client/stage-layout.ts`, about `{ x: 16, y: 56, width: 84, height: 364 }`:
  - It runs from just under the header to just above the synergy strip.
  - The event log below starts at y 506, so the two never meet.
  - The enemy row's leftmost panel starts at x 164 with the most enemies (4). The center play row's leftmost slot starts at x 116 with the most combatants (8). The column stays clear of both.
- The order runs top to bottom, one row per entry, up to 8 rows of about 44px:
  - Each row has a class medallion (reusing the class-image and initials-placeholder helpers) with the total beside it.
  - Active: gold ring. Done: dimmed. Dead: greyed and struck.
  - Hover: a tooltip with the name and roll, e.g. `Warden — d20 13 + 4 = 17`.
  - A small "Round N" caption heads the column.
- No existing region moves. A layout test pins that `TRACKER` doesn't overlap the header, the event log, the synergy strip, the widest enemy row or the widest center play row.
- `InitiativeRolled` adds a log line and refreshes the tracker when played in the event batch animator.
- A quick `prototype` of two or three placements is allowed before committing, as ticket 06 of Classes did.

### Docs ([04](issues/04-initiative-docs.md))

- CONTEXT.md:
  - Add **Round**, **Initiative** and **Turn order**.
  - Update Class (bonus now used), Block (round wraps in initiative order), Belief state (public seed includes initiative) and Balance run (first mover = round-1 initiative winner; the seat swap no longer decides who acts first).
- ADR 0008. Rejected alternatives: a fixed seat order, one roll per battle, and a weighted shuffle with no visible roll.
- SPEC.md and ARCHITECTURE.md are updated where they describe turn order. The `.scratch/classes/map.md` "not yet specified" lines for initiative and the tracker point here.

## Testing Decisions

- **Rules** (`test/`, via `resolve` and `createBattleFromSpecs`):
  - The order sorts by total, then bonus, then tiebreak; construct tie cases with a fixed seed.
  - The same seed gives the same order. Some seed gives a different order in round 2.
  - A bonus of +4 moves first measurably more often over many seeds.
  - The dead are never rolled. A combatant killed mid-round is skipped.
  - Double turn: block gained last round expires correctly at the second turn start, and slot expiry fires once at the wrap.
  - The opening draw goes to the initiative winner.
  - A fallback kill at the boundary is excluded from the new roll.
  - `InitiativeRolled` precedes the round's `TurnStarted`.
- **Session and replay**: a recorded battle re-derives the same state and events. The view exposes `initiative`.
- **Server**: the turn timer re-arms on a double turn.
- **Sim**: the first mover follows `initial.activeIndex`. `mergeBalanceReports` is still exact.
- **Client**: `computeTurnOrder` states across a round, including a death, and the header text.
- **`pnpm verify`** passes, including the balance smoke run. First-mover numbers shift, and that is expected.
- **Manual (`run` skill)**: a coop battle against a class with a non-zero bonus shows the tracker reordering each round, with log lines that match.

## Out of Scope

- Effects that change initiative mid-battle (haste or slow statuses, cards that act "next").
- Showing next round's order ahead of time.
- Turn-planner lookahead past its own turn, which ADR 0006 already rules out.
- A per-class initiative metric in the Balance run.
- Animating tracker reorders beyond a simple refresh.
