# 07: Prove deterministic replay and immutability

**What to build:** The complete rules and session path can be replayed from the mode, seed, and human intent log to produce byte-identical final state and event sequences.

**Blocked by:** 02: Construct seeded battles from mode specifications; 03: Resolve the core turn and card flow; 04: Resolve multi-combatant targeting and battle completion; 05: Apply status effects and defensive modifiers; 06: Expose complete human-turn validation

**Status:** resolved

- [x] Two sessions with the same mode, seed, and human intents produce deeply equal final states.
- [x] The same replay also produces an identical event sequence.
- [x] `resolve` deep-clones at its boundary and never mutates caller-owned state.
- [x] Replay coverage includes seeded deck flow, turn advancement, effects, status changes, targeting, death, and battle completion.
- [x] Rules and session tests verify that no uncontrolled randomness, wall-clock time, or timers affect results.

## Answer

Replay seam added at `src/session/replay.ts`: `replay(initial, cards, intents)` rebuilds a `BattleSession` from the initial battle state and replays the accepted-only human intent log, returning `{ state, events }` (events include the session's opening `TurnStarted`). Throwing on any rejected intent keeps replay logs canonical.

Proof lives in `test/replay.test.ts`:
- Two driven sessions with the same mode, seed, and intents produce deeply equal final states and byte-identical (JSON-string-equal) event sequences; a direct replay of the same log matches byte-for-byte.
- Different seeds shuffle decks differently while each seed still replays identically; an empty-deck reshuffle (rng-chained) replays identically too.
- Coverage driver plays every available card each turn (targeting the first suggested enemy) to `BATTLE_OVER`, exercising CardsDrawn/reshuffle, multi-turn advancement, damage/block/poison status ticks, explicit targeting, `ActorDied`, and `BattleEnded`.
- Immutability: JSON-snapshot equality proves `resolve`/session never mutate caller-owned state; result state/combatant/status objects are not aliased to the input.
- Determinism: with `Math.random`, `Date.now`, and `setTimeout` patched to throw, the full replay path still produces identical results (and no timer is armed).

All 81 tests pass; `tsc --noEmit` and eslint clean.
