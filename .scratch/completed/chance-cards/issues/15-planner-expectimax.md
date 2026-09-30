# 15: Turn planner expectimax over Rolls

**What to build:** An AI seat on the planner profile weighs a Chance card by its odds without knowing the roll. It resolves each Roll play twice, forced to success and to failure, from identical `rngState` and deck state. It then values the play as the probability-weighted mean of the best value after each outcome, and backs values up the merged DAG (expectimax). With no Roll cards in play, its decisions are exactly as today. Its forced outcomes never move the real `rngState`, so replays stay byte-identical.

Spec: [Chance cards](../spec.md), Turn planner. Decision: [ADR 0007](../../../docs/adr/0007-turn-planner-averages-over-roll-outcomes.md), [Planner chance nodes and their budget cost](04-planner-chance-nodes.md) and [Expected-value search under a node budget](03-expected-value-search-research.md). Reuse the prototype's findings, not its code.

**Blocked by:** 14 (Roll effect in rules and content).

**Status:** resolved

- [x] Roll plays expand into two forced outcomes, and a play's value is `p·best(success) + (1−p)·best(failure)` with `p = (sides − hitsOn + 1) / sides`
- [x] Positions take the max over their plays, with END_TURN always an option scored at the position
- [x] Depth-by-depth expansion and the width cap are kept
- [x] The expectation of `PlanScore` is strict and component-wise: expected outcome (won / not lost / lost) first, then expected weighted value, with no blending weight
- [x] Budget: one unit per outcome resolve, so a Roll play costs 2 and the width cap counts it as 2. A Roll is expanded all-or-nothing and skipped when fewer than 2 units remain. The default budget stays 2000.
- [x] The first-arrival `seen` set becomes a key→node memo shared across outcomes. It stores values, and probability lives on the Roll edge. The transposition key is unchanged.
- [x] Belief state and `scoreEndOfTurn` are unchanged
- [x] Tests cover expectimax values, strict `PlanScore` expectation, the 2-unit cost with all-or-nothing skip, and memo sharing across outcomes
- [x] A test shows decisions without Rolls identical to the current planner
- [x] New replay test: a battle where a planner-profile AI seat holds fixture Chance cards replays byte-identically
- [x] `verify` passes

## Comments

- **Seam.** `src/rules/turn-planner.ts` now exports `searchTurn(real, cards, config, profile) → TurnSearch { intent, value, resolves }` next to `planTurn` (which returns `searchTurn(...).intent`). `value` is the expected `PlanScore` of the chosen plan, and `resolves` is the budget spent. The Roll tests in `test/turn-planner.test.ts` use it with a unit-weight profile, so expected values can be worked out by hand. `chooseEnemyIntent` is unchanged.
- **Search.** The first-arrival `seen` set is now a key→`Position` memo, and each position keeps its expanded plays. A Roll play (`rollOf` on an action-row play) resolves through `resolveForcedRoll` twice, with chance `hitChance` / `1 − hitChance` on the edge. A Roll costs 2 in the budget and in the width cap. It is skipped whole when fewer than 2 units remain, and later plain plays can still use the last unit. Values are backed up after the search by memoized DFS: max at positions (END_TURN is the position's own score), and a component-wise chance-weighted mean at Roll plays. If a free play loops back to a position on the current path (for example a 0-cost draw that redraws itself), that position counts only its own score.
- **Exact no-Roll equivalence (a deviation from the prototype's rule).** Taking the argmax over root plays with stable-order tie-breaks is *not* identical to the old planner. The old planner credits a merged position's continuation only to the plan that reached it first. With free cards, a later, lower-indexed plan can reach the same position at a deeper depth, and the tie then breaks differently. I found real divergences with 0-cost draw cards. So each backed-up value carries a credited first step, the old `first`. Without Rolls, the root value's credited step is exactly the old `best.first`, and it is returned. The credit is reset to null past a Roll outcome, so with Rolls a credited step always reaches the best value through certain plays. If the root's best value carries no credit, the planner falls back to the best root option in stable order. That fallback is defensive and effectively unreachable, because a Roll outcome and a play without a Roll hardly ever reach the same position.
- **Equivalence evidence.** `test/reference-turn-planner.ts` is a frozen copy of the pre-Roll planner, used only by tests. The tests compare against it on 600 generated states at 4 budgets and on whole fixture-content battles, and they pin the 0-cost cycle case where the naive rule diverges. Ad hoc, outside the repo: 160k generated states with 0-cost draw/loop cards at 4 budgets, and all three shipped balance presets at their full 500 seeds (253,631 planner decisions). Both had 0 differences.
- **Replay.** A new test in `test/replay.test.ts` has a planner seat with fixture Chance cards (`reckless`, `wild`) roll both a hit and a miss. The battle replays byte-identically. It is also re-run by the rules alone from every resolved intent, with no planner consulted, to show that planning never touches the real state.
- **Not changed.** Belief state, `scoreEndOfTurn` and `expectedTurnDamage`, which still ignores Roll-branch damage in the enemy threat, as the spec says.
