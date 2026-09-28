# 15: Turn planner expectimax over Rolls

**What to build:** An AI seat on the planner profile weighs a Chance card by its odds without knowing the roll. It resolves each Roll play twice, forced to success and to failure, from identical `rngState` and deck state. It then values the play as the probability-weighted mean of the best value after each outcome, and backs values up the merged DAG (expectimax). With no Roll cards in play, its decisions are exactly as today. Its forced outcomes never move the real `rngState`, so replays stay byte-identical.

Spec: [Chance cards](../spec.md), Turn planner. Decision: [ADR 0007](../../../docs/adr/0007-turn-planner-averages-over-roll-outcomes.md), [Planner chance nodes and their budget cost](04-planner-chance-nodes.md) and [Expected-value search under a node budget](03-expected-value-search-research.md). Reuse the prototype's findings, not its code.

**Blocked by:** 14 (Roll effect in rules and content).

**Status:** ready-for-agent

- [ ] Roll plays expand into two forced outcomes, and a play's value is `p·best(success) + (1−p)·best(failure)` with `p = (sides − hitsOn + 1) / sides`
- [ ] Positions take the max over their plays, with END_TURN always an option scored at the position
- [ ] Depth-by-depth expansion and the width cap are kept
- [ ] The expectation of `PlanScore` is strict and component-wise: expected outcome (won / not lost / lost) first, then expected weighted value, with no blending weight
- [ ] Budget: one unit per outcome resolve, so a Roll play costs 2 and the width cap counts it as 2. A Roll is expanded all-or-nothing and skipped when fewer than 2 units remain. The default budget stays 2000.
- [ ] The first-arrival `seen` set becomes a key→node memo shared across outcomes. It stores values, and probability lives on the Roll edge. The transposition key is unchanged.
- [ ] Belief state and `scoreEndOfTurn` are unchanged
- [ ] Tests cover expectimax values, strict `PlanScore` expectation, the 2-unit cost with all-or-nothing skip, and memo sharing across outcomes
- [ ] A test shows decisions without Rolls identical to the current planner
- [ ] New replay test: a battle where a planner-profile AI seat holds fixture Chance cards replays byte-identically
- [ ] `verify` passes
