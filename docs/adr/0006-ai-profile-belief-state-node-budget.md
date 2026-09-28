# ADR 0006: AI profiles live in battle state, the AI plans from a belief state, and it is budgeted in nodes

Status: Accepted

## Context

The enemy used to walk a fixed pass order. It is being replaced by a turn planner that searches the rest of its turn through `computeValidActions` and `resolve`, and balance runs pit AI seats of different skill against each other. Three choices shape how the AI stays deterministic, replay-safe and fair. Each one is hard to reverse and would surprise a reader who didn't know the reasons.

## Decision

1. **The AI profile lives in the battle state.** Each combatant carries an optional `aiProfile` id (`CombatantSpec` → `Combatant`), resolved against a closed table of profile data in Rules (`src/rules/ai-profiles.ts`). The `chooseEnemyIntent(state, cards, config)` signature doesn't change, and `replay(initial, cards, intents)` rebuilds AI behaviour from the initial state alone. Nothing is added to the intent log, and an AI-vs-AI battle can give each seat a different profile. An absent profile means `planner`, and an unknown id fails at content validation and battle construction.
2. **The AI plans from a belief state.** Before planning, the policy replaces every draw pile with a reshuffle of its card multiset and replaces `rngState`, using an AI-private RNG seeded from public state only (`src/rules/belief-state.ts`). Decisions therefore can't depend on hidden information, including a `draw` mid-plan. They stay deterministic too: the same state gives the same intent, and replays stay byte-identical.
3. **The AI is budgeted in nodes, never in time.** The planner's work is capped by a count of `resolve` calls set in the profile entry (default 2000, about 23 ms at worst on the server; see ticket 05 of `.scratch/enemy-ai-balance/`). When the cap bites, a width cap expands only the best-scoring positions at each depth. A wall-clock budget would make a decision depend on CPU speed and load, and so break replay.

## Considered Options

- **Profile passed in `RulesConfig` or per session:** replay would need the extra input, and per-seat profiles would need a side table. Rejected.
- **Plan on the real state:** simpler and stronger, but the AI would know every upcoming draw. That breaks fairness toward human seats, and in pvp it breaks symmetry. Rejected.
- **Multi-sample determinization or MCTS past the planner's own turn:** out of scope until balance runs show multi-turn blunders.
- **Time-boxed or iterative-deepening search:** rejected for the non-determinism above.
