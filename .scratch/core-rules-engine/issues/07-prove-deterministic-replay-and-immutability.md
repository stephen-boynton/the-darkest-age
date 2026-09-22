# 07: Prove deterministic replay and immutability

**What to build:** The complete rules and session path can be replayed from the mode, seed, and human intent log to produce byte-identical final state and event sequences.

**Blocked by:** 02: Construct seeded battles from mode specifications; 03: Resolve the core turn and card flow; 04: Resolve multi-combatant targeting and battle completion; 05: Apply status effects and defensive modifiers; 06: Expose complete human-turn validation

**Status:** ready-for-agent

- [ ] Two sessions with the same mode, seed, and human intents produce deeply equal final states.
- [ ] The same replay also produces an identical event sequence.
- [ ] `resolve` deep-clones at its boundary and never mutates caller-owned state.
- [ ] Replay coverage includes seeded deck flow, turn advancement, effects, status changes, targeting, death, and battle completion.
- [ ] Rules and session tests verify that no uncontrolled randomness, wall-clock time, or timers affect results.
