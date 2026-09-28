# 04: Belief state (no cheating)

**What to build:** The planner decides only from what its seat could legitimately know. Before planning, it builds a **belief state** from the real state, so it can never "know" anyone's upcoming draws, including its own.

- **Reshuffled piles:** every combatant's draw pile is replaced by a reshuffle of its known multiset, and `rngState` is replaced.
- **Private RNG:** both of these come from an AI-private seeded RNG. It is seeded from public state only (for example, turn number, active index and public piles), so decisions stay deterministic, replay-safe and independent of hidden information.
- **Other hands:** other combatants' hands are empty during the AI's MAIN phase by rule. The belief state asserts this, and if it ever stops holding, it hides them.
- **Mid-turn draws:** a `draw` effect during planning draws from the belief state, not the real deck.
- **Scope:** planning past the planner's own turn, including multi-sample determinization, is out of scope.
- **Docs:** CONTEXT.md gains **Belief state**.

**Blocked by:** 03 (Turn planner tracer)

**Status:** resolved

- [x] The planner plans only on a belief state built from public information
- [x] Property test: for many seeds, two states that differ only in any combatant's deck order and in `rngState` give the same intent
- [x] The property test includes a scenario with a `draw` card in hand
- [x] The empty-other-hands assumption is checked, and other hands are hidden if it fails
- [x] Same state plus same profile still gives the same intent
- [x] CONTEXT.md defines **Belief state**
