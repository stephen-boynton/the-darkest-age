# 04: Planner chance nodes and their budget cost

Type: prototype
Status: resolved
Blocked by: 01, 03

## Question

How does the Turn planner branch at a Roll, and what does it cost?

Prototype a throwaway chance-node expansion in the planner on a branch, and measure node use and decision quality on seeded battles with a Roll card in hand. Then decide:

- How a Roll's outcomes are expanded (each outcome resolved with a forced die value? a probability-weighted mean of the child scores?).
- How chance nodes count against the node budget and interact with the width cap and the transposition key.
- Whether the Belief state needs any change (the planner must never use the real `rngState` to see a roll coming).
- Whether this needs an ADR alongside ADR 0006.

## Comments

**From Roll effect schema and resolution (01).** `resolve` gets a rules-internal forced-outcome option. It is never on the wire, still advances `rngState` by one step, and emits `DieRolled` with a representative face (the Hit number on success, 1 on failure). A card has at most one Roll, so there are always exactly two outcomes.

**From Self-harm effect for backfires (02).** The effect is `loseHp` (HP loss): it skips block, is unscaled and can kill its source. A lethal self-hit stops the card, and if the battle continues, the turn passes straight on, so a plan that self-kills ends there. `scoreEndOfTurn` already scores own HP, allies lost and the outcome, so no scoring change is needed.

**Prototype (2026-09-28).** On branch `prototype/planner-chance-nodes` (not pushed; worktree `../dag-proto-wt`): the chance-node planner in `src/rules/turn-planner-chance.PROTOTYPE.ts`, the harness in `src/sim/chance-nodes.PROTOTYPE.ts` (four prototype Roll cards in a Gambler deck), and run outputs in `.scratch/chance-cards/prototype-04-runs/`. Results (1,000 games per cell; the "blended" column spans K = 10 and K = 100):

| Battle | Current planner | Expectimax, strict | Expectimax, blended |
|---|---|---|---|
| Gambler vs Spider Queen | 64.8% | 69.9% | 69.7–70.1% |
| Gambler vs Warden | 78.3% | 83.5% | 81.1–82.5% |
| Coop stress (5-energy Gambler) | 38.4% | 41.4% | 42.6–43.0% |
| Control, no Roll cards | 20.1% | 20.1% | 20.1% |

- **Decision quality.** On 300 Roll decisions judged by a 50k-node oracle:
  - Expectimax agrees on 99.3%, with zero regret (the misses are ties).
  - The current planner agrees on 66%, and 2.7% of its picks lower the chance to win.
- **Node use per decision with a Roll in hand.**
  - About 30 in 1v1, where the budget never bites.
  - About 360 in coop stress (2.2 ms mean, 75 ms worst). The budget runs out on 5.7% of decisions, and no Roll is ever skipped.

## Answer

Resolved by prototype and grilling on 2026-09-28. Recorded as ADR 0007 (`docs/adr/0007-turn-planner-averages-over-roll-outcomes.md`).

- **Expansion.** A Roll play is resolved twice, forced to success and to failure, with identical `rngState` and deck state. It is valued as the probability-weighted mean of the best value after each outcome. Positions take the max over their plays, with END_TURN always an option scored at the position. The search keeps its depth-by-depth expansion and width cap, then backs values up the DAG.
- **Expectation rule (`PlanScore`).** Strict and component-wise: expected outcome first, then expected value. There is no blending weight. It picks the same move as the blended rule on 93–94% of decisions, with negligible regret.
- **Budget.** One unit per outcome, so a Roll play costs 2. The width cap counts it as 2. A Roll is expanded all-or-nothing and skipped when fewer than 2 units remain. The default budget stays at 2000.
- **Transpositions.** The seen set becomes a key→node memo, shared across outcomes. It stores values, not probability, which lives on the Roll edge. The key is unchanged.
- **Belief state.** No change.
- **ADR.** Yes: ADR 0007, and the Turn planner glossary entry now mentions averaging over Roll outcomes.
- **Without Rolls, behaviour is unchanged.** The control battle was identical, so shipping this changes no existing balance numbers.
