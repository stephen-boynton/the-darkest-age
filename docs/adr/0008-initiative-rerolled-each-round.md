# ADR 0008: Initiative is re-rolled each round and stored in battle state

Status: Accepted. Point 1 amended by ADR 0013 (round 1 is rolled under the battle's opening).

## Context

Turn order was fixed seat order: `changeTurn` walked `activeIndex` up through `combatants`, and a wrap back to a lower index marked the round. The same seat opened every battle and every round ran in the same order. The Class initiative bonus was authored and shown in the lobby but consumed by nothing. Turn order has to stay deterministic and replay-exact, stay public to every seat, and keep Rules free of class content. See `.scratch/initiative/`.

## Decision

1. **Re-rolled every round from the battle RNG.** At the start of each round every living combatant rolls d20 + its initiative bonus, drawn from `BattleState.rngState` in combatant index order (`rollInitiative` in `src/rules/initiative.ts`). Combatants act in descending total; ties go to the higher bonus, then to a tiebreak value drawn from the RNG for tied groups only. Round 1 is rolled at battle construction, after the deck shuffles, and its winner gets the opening draw. Later rounds are rolled at the round wrap after slot expiry, fallbacks and the completion check, so combatants those kill are not rolled. A combatant can act last in one round and first in the next (a double turn); block and slot expiry already key off the round, so no special case is needed.
2. **This round's order is stored in battle state.** `BattleState.initiative` holds `{ combatantIndex, roll, bonus, total }` entries, highest first. The next actor is the next living entry after the active combatant, and running out of entries is the round wrap. Views, reconnects and `replay(initial, cards, intents)` need no extra input, the same reasoning as ADR 0006. The roll is public: `InitiativeRolled { turnNumber, order }` is never redacted and precedes the round's first `TurnStarted`, and the Belief state's public seed includes it.
3. **The bonus arrives flat.** `CombatantSpec` and `Combatant` carry `initiativeBonus`, copied from the class by class-to-spec flattening (`combatantSpecFor`). This reverses the Classes decision that the initiative bonus stays in class content (`.scratch/classes/`, ticket 03); Rules still read no class content.

## Considered Options

- **Fixed seat order:** the bonus stays meaningless, the same seat always opens, and every round has the same tempo. Rejected.
- **One roll per battle:** makes the bonus count but fixes the order for the whole battle, so the round-1 winner keeps its tempo edge throughout. Rejected in favour of re-rolling, which keeps tempo uncertain and lets the bonus act as an average edge.
- **Weighted shuffle with no visible roll:** the bonus weights a random order, but players see an order they can't check. A visible d20 + bonus reads as a fair roll ("d20 13 + 4 = 17") and matches public Roll effects. Rejected.
- **Order derived on demand instead of stored:** every consumer (views, the server's turn timer, replay, the client tracker) would need to re-derive it and the RNG position it came from. Rejected.

## Consequences

The Balance run's first mover is the team of the round-1 initiative winner (`initial.activeIndex`), not the first seat; the per-seed seat swap stays, varying tiebreaks and RNG draws. Replays of battles recorded before this change don't reproduce, since the RNG sequence differs. The server's turn-timer key `battle:turnNumber:activeIndex` stays unique on a double turn because the round differs.
