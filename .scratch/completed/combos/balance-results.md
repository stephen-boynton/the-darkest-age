# Combos: balance results

Shipped presets, 500 seeds each (`npm run balance -- <preset>`), run on the commit before this work and after it. "Before" is the synergy-card model, "after" is ADR 0014. Team 0 is the first listed class.

| Matchup | Profile | Team 0 wins before | Team 0 wins after | Combos fired before / after | Self-combos after |
| --- | --- | --- | --- | --- | --- |
| pvp Warden mirror | rules | 500 / 1000 | 500 / 1000 | 0 / 0 | 0 |
| pvp Warden mirror | planner | 500 / 1000 | 500 / 1000 | 0 / 0 | 0 |
| pve Warden vs Spider Queen | rules | 396 / 1000 | 489 / 1000 | 0 / 0 | 0 |
| pve Warden vs Spider Queen | planner | 262 / 1000 | 502 / 1000 | 0 / 0 | 0 |
| coop Warden + Pyrotechnik vs Queen + Baby Spiders | rules | 694 / 1000 | 762 / 1000 | 505 / 511 | 0 |
| coop Warden + Pyrotechnik vs Queen + Baby Spiders | planner | 598 / 1000 | 742 / 1000 | 171 / 15 | 0 |

## What moved

- **The Warden gains in pve and coop.** Opportunity Attack (Warden) and Fireball (Pyrotechnik) cost 2 to stage before and cost their `actionCost`, 1, now. That is the likely main cause. In pve, with no partner, the Warden's staged Opportunity Attack still expires into its action; it just costs half as much. The pve first-mover win rate, 26 to 40% before, is 49 to 50% after, which suggests the Warden's old energy shortfall was the thing behind it.
- **The planner no longer stages.** Every combo card is now a playable card, so the planner can compare playing it now with staging it. Without a partner it plays: Opportunity Attack stages in 0% of pve and pvp draws (it was 51 to 54%) and 2% in coop. In coop the planner's combos fell from 171 to 15, and its win rate sits at the `rules` profile's (74% against 76%). The scoring still credits a slot only with its own combo version. A trial that also credited the ally's gain from pairing raised coop combos to 35 and changed no win rates, so it was dropped.
- **No self-combos happen on shipped decks.** The Warden's deck holds one `strike` card and the Pyrotechnik's one, so a combatant rarely draws two. The planner does plan them when it has two (`test/turn-planner.test.ts`).
- **pvp mirror is unchanged** at 500/500, with stages down about 15% for the `rules` profile and none for the planner.

## Open for tuning

The cost drop is a consequence of one cost per card (ADR 0014, decision 6), not a retune. Raise the `actionCost` of Fireball and Opportunity Attack back to 2 to restore the old staging price, which would also double their price as normal plays.
