# ADR 0013: The opening round is a construction-time rules choice

Status: Accepted. Amends ADR 0008, point 1.

## Context

Playtesting showed that in PvE and co-op the players should act first in round 1, but round 1 was a plain **Initiative** roll (ADR 0008), so an enemy could open the fight. We also want a **Surprise round**, where one side surprises the other and round 1 holds only the surprising side's turns. PvP keeps the plain roll. For now, surprise can be picked only in the CMS Balance Lab. See `.scratch/opening-round/`.

## Decision

1. **The opening is a `RulesConfig.opening`, read only at battle construction.** `BattleOpening` is `{ kind: 'initiative' }`, `{ kind: 'teamFirst', team }` or `{ kind: 'surprise', team }`; absent means `initiative`. `createBattleFromSpecs` rolls round 1 under it (`applyOpening` in `src/rules/initiative.ts`), and the result is stored only through `BattleState.initiative`. Round 2's wrap rolls every living combatant as before, so `resolve`, replay, views and the Belief state need no new input. Modes map to openings in content (`MODE_OPENINGS`): PvE and co-op are team 0 first, PvP is initiative.
2. **Team first rolls everyone.** Every living combatant rolls and draws tiebreaks exactly as in a plain roll, then the entries are stable-partitioned so the named team comes first and each side keeps its rolled order. The RNG stays aligned with a plain roll, so the deck draws and later rounds of a team-first battle match its plain-roll twin.
3. **Surprise rolls only the surprising team.** Only that team's living combatants roll and draw tiebreaks. The surprised side skips round 1 and first acts in round 2's normal roll. Round-1 block from a `startingBlock` trait and slot expiry need no special case: they already key off the round.

An opening whose team has no combatant throws.

## Considered Options

- **A fixed seat order for players first:** simple, but the players' own order would ignore their initiative bonuses, and it would be a second ordering rule beside the roll. Rejected: rolling everyone and partitioning keeps the bonus meaningful within each side.
- **A stored "surprised" flag on combatants:** `changeTurn` would skip flagged combatants in round 1. It adds state that views, replay and the Belief state would carry for one round, and a second place to get turn order wrong. Rejected: leaving the surprised side out of round 1's stored order says the same thing with no new state.

## Consequences

Seeded PvE and co-op battles open differently from before this change, though the RNG sequence is unchanged. The surprising side can take a double turn across rounds 1 and 2, as ADR 0008 already allows. Balance matchups carry an `opening`, and reports state it; older reports without one read as `initiative`. The pve and co-op balance presets open team 0 first to match the live game.
