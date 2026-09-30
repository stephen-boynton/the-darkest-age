# 03: Expected-value search under a node budget

Type: research
Status: resolved
Blocked by:

## Question

What do primary sources say about adding chance nodes to a bounded game-tree search like the Turn planner (a single-actor turn search with transposition merging, a width cap and a node budget counted in `resolve` calls, see ADR 0006)?

- Expectimax and its pruning variants (Star1/Star2, *-minimax), and whether any of them apply to a single-agent, max-only turn search.
- How chance nodes are usually charged against a node budget, and how width caps and beam-style truncation interact with probability-weighted children.
- Transposition merging across chance outcomes: when merging is sound, and whether positions should carry probability mass.
- Cheaper alternatives (sampling a few outcomes, and deterministic "expected effect" substitution) and their known failure modes.

Findings go to `research/expected-value-search` with a pointer from this ticket.

## Comments

**Research findings (2026-09-28).** On branch `research/expected-value-search` (not pushed), file `.scratch/chance-cards/research-expected-value-search.md`. Gist:

- The planner's best-reachable-leaf search is exact only without chance. A Roll makes a plan a contingent policy, so the planner must back up values as expectimax over a memoized DAG (max at positions, probability-weighted mean at Roll plays), following OpenSpiel's reference `expectiminimax`.
- Group die faces into two outcomes (success and failure), resolve each with a forced die value that leaves `rngState` and deck state equal across branches, and charge one budget unit per outcome resolve. Expand each Roll all-or-nothing, and count it as 2 in the width cap. The Belief state needs no change.
- Transposition merging stays sound because values are path-independent. Store values, not probability mass, and keep probability on chance edges. The current "first arrival wins" `seen` set must become a key→value memo.
- END_TURN makes every static score a lower bound, so truncation is conservative. Star1 and Star2 (built for alternating trees, needing upper bounds) buy little. Sampling ("averaging over clairvoyance", biased high) and expected-effect substitution (thresholds, backfires, no recourse; biased low) are both rejected. `PlanScore` needs an explicit rule for taking expectations.
- Academic full texts were blocked by sandbox policy, so the paper claims come from abstracts and are marked as such.

## Answer

The findings in the comment above are the answer. The full write-up is on branch `research/expected-value-search`: `.scratch/chance-cards/research-expected-value-search.md`. **Recommendation for ticket 04:** use exact expectimax over a memoized DAG with two outcomes per Roll, one budget unit per outcome, and a key→value memo. Reject both sampling and expected-effect substitution. `PlanScore` needs an explicit rule for taking expectations. An ADR next to ADR 0006 is warranted.
