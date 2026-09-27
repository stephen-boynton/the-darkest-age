# 01: Ordered turn lifecycle phases

**What to build:** Replace the inline turn-change chain with named lifecycle phases, each an ordered list of steps, running synchronously inside the rules engine. The order is:

1. Turn end, for the outgoing combatant (empty until issue 02 adds status hooks).
2. Turn boundary: synergy expiry.
3. The TurnStarted event.
4. Turn start, for the incoming combatant: refill energy, tick statuses, deal a hand if it is empty.
5. Combo fizzle, then the battle-completion check.

A combatant who dies during turn start skips the rest of their turn-start steps.

This is a pure refactor: the event log for every existing battle must be identical.

**Blocked by:** none.

**Status:** ready-for-agent

- [x] Turn change runs as named phases: turn end, turn boundary, turn start, then the post-phase steps
- [x] Each phase is an ordered list of steps; a new behaviour is added as one step in one list
- [x] A combatant killed during turn start skips their remaining turn-start steps (it replaces the ad-hoc alive guard on dealing a hand)
- [x] Battle completion is still detected in the same resolve when a turn-start effect kills the last member of a team
- [x] Event order is unchanged; the energy refill may move after TurnStarted because it emits no event
- [x] Existing turn-flow, status-effects, combo, combo-fizzle, synergy-slots and replay tests pass unchanged

## Comments

- Implemented in `src/rules/resolve.ts` as `TURN_END`, `TURN_BOUNDARY`, `TURN_START` and `AFTER_PHASES` step lists run by `changeTurn`. A differential fuzz (3,000 random battles, ~260k resolves, old vs new resolver on identical inputs) showed identical events and state. The one intended state difference: a combatant killed at turn start now skips the status countdown, so their leftover statuses stay as they were at death.
- **Pre-existing gap found, not fixed (out of scope):** when a combatant dies at their own turn start and two or more teams still live, the engine leaves them active in MAIN. `BattleSession` rejects every intent from a dead actor, END_TURN included, so a human seat stalls and an AI seat throws `AI intent rejected`. This predates the refactor. Fixing it (for example, passing the turn on) changes the event log, so it needs its own ticket.
