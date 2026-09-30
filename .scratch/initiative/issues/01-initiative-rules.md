# 01: Initiative in rules

Type: task
Status: resolved
Blocked by:

Spec: [Rules](../spec.md#rules-01)

## What to build

Turn order in Rules comes from a per-round initiative roll instead of seat order.

- `initiativeBonus: number` on `CombatantSpec` and `Combatant` (`src/rules/types.ts`). `combatantSpecFor` (`src/content/classes.ts`) copies it from the class. Update test fixtures that build specs or combatants.
- `InitiativeEntry { combatantIndex, roll, bonus, total }` and `BattleState.initiative: InitiativeEntry[]`, sorted highest first, living combatants only.
- New `src/rules/initiative.ts` with a pure `rollInitiative(state) → { entries, rngState }`: d20 (`nextRandom` + `rollFace` from `rng.ts` and `roll.ts`) + bonus. Sort by total desc, then bonus desc, then an RNG tiebreak for tied groups only, drawn in a fixed order.
- New public event `InitiativeRolled { turnNumber, order }` in `BattleEvent`.
- `createBattleFromSpecs` (`src/rules/battle.ts`): roll round 1 after the deck shuffles. `activeIndex` becomes the winner, and the winner gets the opening draw.
- `changeTurn` (`src/rules/resolve.ts`):
  - The next actor is the next living entry in `initiative` after the active one.
  - At the end of the order: `turnNumber++`, mark `expiringBlock`, run `TURN_BOUNDARY`, then the completion check, then roll again and emit `InitiativeRolled`, then `TurnStarted` for the first entry.
  - Remove the `activeIndex <= previous` wrap test.
- `publicSeed` (`src/rules/belief-state.ts`) includes `initiative`.

## Acceptance criteria

- [ ] Order sorts by total, then bonus, then tiebreak (fixed-seed tie cases).
- [ ] Same seed gives the same orders every round. Some seed produces a different order in round 2.
- [ ] Over many seeds, a +4 bonus acts first more often than a +0.
- [ ] The dead are never rolled. A combatant killed mid-round is skipped.
- [ ] Double turn: last in round N and first in N+1 works. Block expiry and slot expiry stay correct.
- [ ] The opening draw goes to the initiative winner.
- [ ] A combatant killed by a fallback at the boundary is not in the new order.
- [ ] `InitiativeRolled` precedes the round's first `TurnStarted`.
- [ ] Turn planner and enemy-policy tests still pass. Determinism lint is clean.

## Comments

- Implemented. Tiebreak: a group tied on total and bonus draws one rng value per member in index order, groups highest first; highest draw acts first. `InitiativeRolled` follows the boundary events and immediately precedes `TurnStarted`; a battle-ending fallback skips the roll. `test/initiative-fixture.ts` (`pinSeatOrder`) keeps seat order for tests that aren't about turn order.
