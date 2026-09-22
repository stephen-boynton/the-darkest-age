# 03: Resolve the core turn and card flow

**What to build:** A battle can advance through `TURN_START`, `MAIN`, and `TURN_END`; a human combatant can play action cards or end their turn, with energy costs and card movement handled correctly.

**Blocked by:** 02: Construct seeded battles from mode specifications

**Status:** resolved

- [x] Turn phases advance correctly and emit the corresponding events.
- [x] Playing an action card spends its energy cost, removes it from the hand, applies its effects, and moves it to discard.
- [x] Playing an exhausting card moves it to exhaust instead of discard.
- [x] Ending a turn advances to the next living combatant and restores the correct energy.
- [x] Draw, discard, and exhaust flows behave correctly when cards are available or require reshuffling.
- [x] Invalid or unavailable intents leave the battle state unchanged.

## Answer

Implemented with TDD (test/turn-flow.test.ts, 14 tests red→green).

- `resolve` (src/rules/resolve.ts) now runs the phase machine: `null` intent performs automatic transitions — `TURN_START`→`MAIN`, and `TURN_END`→next living combatant's `TURN_START` (turnNumber increments on wrap, energy restored to maxEnergy for the next combatant, `TurnStarted` emitted). `END_TURN` in `MAIN` moves the phase to `TURN_END`. Starting a combatant's turn does not touch the previous combatant's energy.
- Playing a card spends the row cost, removes it from the hand, and moves it to discard — or exhaust for `row: 'synergy'` or `card.exhaust === true`. Effects apply: damage to `targetIndex` (`DamageDealt`), defend/block (`BlockGained`), heal capped at maxHp, draw (`CardsDrawn`), poison/strength/frail into `statuses`, shieldTeam to all living teammates.
- Draw reshuffles the discard pile into the deck with the chained battle rng (`shuffle`, `state.rngState`) when the deck empties; stops cleanly when nothing can be drawn. Deterministic: same seed → same draw order.
- Invalid plays (unknown card, missing row, insufficient energy) leave the state unchanged with no events; `resolve` never mutates its input.
- `BattleSession` auto-advances `TURN_START`/`TURN_END` to `MAIN` (constructor and after each intent), merges auto events into intent results, and only accepts intents in `MAIN` (others reject `out_of_turn`).
- Content: `CardDefinition.exhaust?: boolean`, passed through catalog validation; shipped exhausting card `second_wind` added to cards.json.

Commits on the current branch; full suite 37/37, tsc + eslint clean, /code-review run with findings addressed.

## Comments

- /code-review (two axes, fixed point 8fc56c9) verdict: OK with notes. Standards: 3×P2 judgement calls (duplicated row cost/availability conditionals — fixed via shared rowCost/rowAvailable; synergy accepted-but-effectless — correct per SPEC, valid-action surfacing belongs to issue 06; pre-validation auto-advance events dropped — fixed). Spec: 3×P2 (resolve accepted PLAY_CARD outside MAIN — fixed with phase gate + tests; poison without target self-poisoned — now no-op, default targeting deferred to 04; shieldTeam included the source — now excludes it per SPEC). Findings owned by issues 04/05/06 were left to those tickets.
