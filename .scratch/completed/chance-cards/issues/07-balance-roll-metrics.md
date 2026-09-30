# 07: Balance-run roll metrics

Type: grilling
Status: resolved
Blocked by: 01

## Question

What does a Balance run report about rolls?

- Per card: rolls made, successes, the observed success rate against the stated odds, and the played-win rate split by outcome?
- How these fold from the roll event alone (metrics come only from the initial state and the `BattleEvent` stream), and how they merge exactly across seed ranges (`totals`, `mergeBalanceReports`).
- What the Markdown summary shows, and whether the shipped presets or the `verify` smoke run need a Chance-card matchup.

## Comments

**From Self-harm effect for backfires (02).** `DamageDealt` gains a required `cause: 'damage' | 'poison' | 'hpLoss'`. The current poison tally (`src/sim/balance.ts:307`, any `sourceIndex === targetIndex`) must switch to `cause === 'poison'`, or HP loss would be counted as poison taken. Whether HP loss gets its own per-class or per-card metric is this ticket's call.

**From Planner chance nodes and their budget cost (04).** The prototype harness (`src/sim/chance-nodes.PROTOTYPE.ts` on branch `prototype/planner-chance-nodes`) already runs Balance runs with a Roll deck, and may help in judging what the report needs. Node use per decision isn't a Balance run metric and stays that way. ADR 0007 keeps the budget in nodes.

## Answer

**Totals.** A new `perCardRolls` tree holds only cards that rolled, keyed by card id and then by die (`"d6/4+"`): `perCardRolls[cardId][die] = { rolls, hits, hitWins, missWins }`. All four are integers, so `addTrees` merges them exactly whatever the worker split. A card whose die changed between merged runs shows up as two die rows and is never blended. It is folded from `DieRolled` alone: `rolls++`, `hits++` on `success`, and at the end of the battle each roll counts toward `hitWins` or `missWins` when its roller's team won (draws count as not won, as `playedWins` does).

**Report.** For each card and die: `hitRate`, `statedHitRate` (exact, `(sides − hitsOn + 1) / sides`, parsed from the die key), a Wilson 95% interval on `hitRate`, and `winRateAfterHit` / `winRateAfterMiss` (per roll, correlational only, like played-win rate; the gap is a rough measure of how much the roll swings games). No flag when stated odds fall outside the interval.

**Rng bias** is pinned by a rules unit test (many seeds, one die, observed rate against stated), not by a balance-run flag.

**HP loss and the cause split.** `foldMetrics` switches on `DamageDealt.cause`: `damage` → damage dealt and block absorbed as now; `poison` → poison taken (replacing the `sourceIndex === targetIndex` test); `hpLoss` → a new `ClassTotals.hpLoss` (HP loss taken, self-inflicted), reported as `hpLossPerRound`. HP loss never counts as damage dealt. There is no per-card HP-loss metric (it follows from misses × the card's fixed loss, and would need attribution guesswork).

**Markdown summary.** A **Rolls** table after the card table: Card | Die | Rolls | Hit rate | Stated | 95% CI | Win rate after hit | Win rate after miss, with a correlational note. It is left out when the matchup made no rolls. The class table gains an "HP loss taken / round" column only when some class in the matchup took HP loss, so existing preset summaries don't change.

**Presets and `verify`.** Rule: the `verify` smoke run must include at least one matchup that rolls, and the smoke test asserts `rolls > 0` there. If no shipped deck carries a Chance card, a `chance` preset is added. Which deck is [Starter Chance cards](08-starter-chance-cards.md)'s call.

Not a metric (unchanged): planner node use per decision (ADR 0007).
