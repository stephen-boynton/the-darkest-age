# 18: Balance-run roll metrics

**What to build:** A Balance run over a matchup with Chance cards reports how the dice fell. For each card and die, it shows:
- the observed hit rate against the stated odds, with a Wilson 95% interval;
- the win rate after a hit and after a miss.

These show in the report and in a Markdown **Rolls** table. Matchups with no rolls look exactly as today.

Spec: [Chance cards](../spec.md), Balance run → Totals, Report, Markdown. Decision: [Balance-run roll metrics](07-balance-roll-metrics.md).

**Blocked by:** 14 (Roll effect in rules and content).

**Status:** ready-for-agent

- [ ] Totals gain `perCardRolls[cardId][die]`, with the die keyed `"d6/4+"` and holding integer `{ rolls, hits, hitWins, missWins }`
- [ ] Folded from `DieRolled` alone: `rolls++`, `hits++` on `success`. At battle end, each roll counts toward `hitWins` or `missWins` when its roller's team won (draws count as not won).
- [ ] `addTrees` merges `perCardRolls` exactly. A card whose die changed between merged runs shows as two die rows, never blended. Only cards that rolled appear.
- [ ] The report gives, per card and die:
  - `hitRate`;
  - `statedHitRate`, parsed exactly from the die key;
  - a Wilson 95% interval on `hitRate`;
  - `winRateAfterHit` and `winRateAfterMiss`.
  Nothing is flagged when the stated odds fall outside the interval.
- [ ] Markdown: a Rolls table after the card table (Card | Die | Rolls | Hit rate | Stated | 95% CI | Win rate after hit | Win rate after miss) with a note that win rates are correlational. It is left out when the matchup made no rolls.
- [ ] Existing preset summaries don't change, and planner node use stays out of the report
- [ ] Tests cover folding, exact merges (including a changed die), the Wilson interval, and the table appearing only when non-empty
- [ ] `verify` passes
