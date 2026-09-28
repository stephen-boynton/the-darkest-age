# ADR 0007: The Turn planner averages over Roll outcomes

Status: Accepted

## Context

A Roll makes the Turn planner's search non-deterministic: the best play after a Roll depends on how it landed. The planner's best-reachable-leaf search is exact only without chance. Left unchanged, it resolves a Roll on the Belief state's own `rngState` and plans as if it knew that one outcome. See ticket 04 of `.scratch/chance-cards/` and the prototype on branch `prototype/planner-chance-nodes`.

## Decision

1. **Expectimax over the position DAG.** At a Roll play the planner resolves the play twice, with the outcome forced to success and to failure (the rules-internal forced-outcome option on `resolve`). Both branches advance `rngState` and deck state identically. The play is valued as the probability-weighted mean of the best value reachable after each outcome. Positions take the max over their plays, with ending the turn always an option scored at the position. The search keeps its depth-by-depth expansion and width cap, then backs values up the DAG.
2. **Merging stores values, not probability.** The "first arrival wins" seen set becomes a map from transposition key to node, so a position reached by several plays, or by different Roll outcomes, is shared and valued once. Probability lives only on the Roll edge. The transposition key is unchanged.
3. **Strict expectation of a PlanScore.** A mix of scores is averaged component-wise: expected outcome (won 2 / not lost 1 / lost 0) first, then expected weighted value. Any change in the chance to win or lose outweighs any value, as it already does for certain outcomes. No blending weight is added to the profile.
4. **Budget.** Each outcome costs one budget unit, so a Roll play costs 2, and the width cap counts it as 2. A Roll is expanded all-or-nothing: it is skipped when fewer than 2 units remain. The default budget stays at 2000.
5. **The Belief state is unchanged.** Forced outcomes never read the real `rngState`.

## Considered Options

- **Resolve one sampled outcome (the unchanged planner):** plans as if it knew the roll. In the prototype it matched a 50k-node expectimax oracle on 66% of Roll decisions, lowered its chance to win in 2.7% of them, and won about 5 points less often in 1v1 battles. Rejected.
- **Average several sampled rolls:** "averaging over clairvoyance", which is biased toward optimism and costs more nodes than the exact two outcomes. Rejected.
- **Substitute an expected effect (e.g. 6.5 damage for "d6 4+: 13 damage"):** misses thresholds such as lethal and backfire risk, and loses the recourse of replanning after the roll. Rejected.
- **Blended expectation (outcome × K + value):** agreed with the strict rule on 93–94% of decisions with negligible regret, but adds a tuning weight. Rejected.
- **Star1/Star2 pruning:** built for alternating trees with upper bounds, and the planner's static scores are lower bounds. Not needed at current node use.

## Consequences

Without Roll cards the planner plays exactly as before. The prototype's control battle was identical over 1,000 games. With Rolls, node use rises, to about 30 per decision in 1v1 and about 360 in 5-combatant coop with a 5-energy Roll deck, where the budget ran out on about 6% of decisions but no Roll was ever skipped.
