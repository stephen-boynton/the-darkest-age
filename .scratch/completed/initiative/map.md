# Map: Initiative

## Destination

Dynamic turn order: each round, living combatants roll d20 + class `initiativeBonus` and act in that order, with a turn tracker on the battle stage. Spec: [spec.md](spec.md).

## Notes

- Domain: rules, session, sim and client. Work in the CONTEXT.md vocabulary (Class, Block, Belief state, Balance run, Turn planner) and respect ADRs 0004–0007.
- Rolls draw from the battle's seeded `rngState`. Rules and Sim keep their determinism lint rules.
- Picks up two items the Classes map left open: "Using the initiative bonus to weight random turn order" and "The turn-order tracker UI".

## Decisions so far

- Roll: d20 + `initiativeBonus`, for every living combatant.
- Ties: higher bonus, then a deterministic RNG tiebreak.
- Re-rolled every round. Back-to-back double turns across a round boundary are allowed.
- Public: the tracker and the log show both the order and the roll values. Next round's order is unknown until rolled.
- The bonus flows flat through `CombatantSpec` onto `Combatant`, reversing the Classes "stays in content" decision. This round's order is stored in `BattleState.initiative`.
- The tracker is a vertical column on the stage's left edge, in the space between the header and the synergy strip and above the event log. The header only changes its text to "Round N"; no region moves.
- The new roll happens after the round boundary's slot expiry and fallbacks, so combatants killed there aren't rolled.

## Tickets

- [01 — Initiative in rules](issues/01-initiative-rules.md)
- [02 — Session, view and sim wiring](issues/02-session-view-sim-wiring.md)
- [03 — Turn tracker](issues/03-turn-tracker.md)
- [04 — Initiative docs and ADR](issues/04-initiative-docs.md)
