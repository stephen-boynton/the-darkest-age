# 18: Balance-run roll metrics

**What to build:** A Balance run over a matchup with Chance cards reports how the dice fell. For each card and die, it shows:
- the observed hit rate against the stated odds, with a Wilson 95% interval;
- the win rate after a hit and after a miss.

These show in the report and in a Markdown **Rolls** table. Matchups with no rolls look exactly as today.

Spec: [Chance cards](../spec.md), Balance run → Totals, Report, Markdown. Decision: [Balance-run roll metrics](07-balance-roll-metrics.md).

**Blocked by:** 14 (Roll effect in rules and content).

**Status:** resolved

- [x] Totals gain `perCardRolls[cardId][die]`, with the die keyed `"d6/4+"` and holding integer `{ rolls, hits, hitWins, missWins }`
- [x] Folded from `DieRolled` alone: `rolls++`, `hits++` on `success`. At battle end, each roll counts toward `hitWins` or `missWins` when its roller's team won (draws count as not won).
- [x] `addTrees` merges `perCardRolls` exactly. A card whose die changed between merged runs shows as two die rows, never blended. Only cards that rolled appear.
- [x] The report gives, per card and die:
  - `hitRate`;
  - `statedHitRate`, parsed exactly from the die key;
  - a Wilson 95% interval on `hitRate`;
  - `winRateAfterHit` and `winRateAfterMiss`.
  Nothing is flagged when the stated odds fall outside the interval.
- [x] Markdown: a Rolls table after the card table (Card | Die | Rolls | Hit rate | Stated | 95% CI | Win rate after hit | Win rate after miss) with a note that win rates are correlational. It is left out when the matchup made no rolls.
- [x] Existing preset summaries don't change, and planner node use stays out of the report
- [x] Tests cover folding, exact merges (including a changed die), the Wilson interval, and the table appearing only when non-empty
- [x] `verify` passes

## Comments

- **Totals** (`src/sim/balance.ts`): `MatchupTotals.perCardRolls: Record<cardId, Record<die, RollTotals>>`, `RollTotals = { rolls, hits, hitWins, missWins }`. Folded in `foldMetrics`'s `DieRolled` case; win attribution happens after the event loop against the battle's winner (turn-cap and wipe draws credit nobody). Die key built by `dieKey(sides, hitsOn)` → `"d6/4+"`. The generic `addTrees` merges it; no merge code was needed.
- **Report**: `MatchupReport.perCardRolls[cardId][die]: RollReport = { rolls, hits, hitRate, statedHitRate, hitRateCI, winRateAfterHit, winRateAfterMiss }`. `statedHitRate` parses the die key and calls `hitChance` from `src/rules/roll.ts`; `hitRateCI` reuses `wilsonInterval`. The after-hit / after-miss win rates are `null` when there were no hits / no misses.
- **Markdown** (`src/sim/summary.ts`, `rollsTable`): a `### Rolls` subsection after the card table, with a correlational note; the Die column reads `d6, 4+`. Omitted when the matchup made no rolls, so existing preset summaries are byte-identical. The JSON report does gain an empty `perCardRolls: {}` per matchup.
- **For ticket 21**: the `verify` smoke assertion `rolls > 0` on a rolling matchup belongs with the `chance-warden` preset; read it as `Object.values(matchup.totals.perCardRolls).flatMap(Object.values).some(d => d.rolls > 0)`.
- Tests: `test/balance.test.ts` (Roll metrics section) with a fixture `gamble` card (all-or-nothing Roll) against a `wall` class.
