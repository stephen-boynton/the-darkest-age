# Opening round — players first and surprise fights

## Context

Playtesting showed that in PvE and co-op the player characters should act first in round 1. Today round 1 is a plain **Initiative** roll (ADR 0008), so an enemy can open the fight. We are also adding the **surprise fight**: one side (players or enemies) surprises the other, and round 1 holds only the surprising side's turns. The surprised side skips round 1, and from round 2 everyone rolls initiative as usual. Surprise can be set only in the CMS Balance Lab for now. Real PvE and co-op battles always use "players first", and PvP keeps the plain roll.

Decisions (from the user):
- Surprise means the surprised side **skips round 1**. They first act in round 2's normal roll.
- Players first means everyone rolls, then **all of team 0 acts in its rolled order, then team 1 in its rolled order**.
- The only place to pick the opening is the Balance Lab. The lobby gets no toggle.

## Design: one `BattleOpening`, used only when the battle is built

The opening affects only round 1, which is rolled inside `createBattleFromSpecs`. The resulting order is stored in `BattleState.initiative`, so replay, views and the belief state need no new input. The round-2 wrap in `changeTurn` ([resolve.ts:276-312](src/rules/resolve.ts#L276-L312)) already rolls every living combatant, so `resolve.ts` doesn't change.

### Rules
- [src/rules/types.ts](src/rules/types.ts): add
  ```ts
  /** How round 1's turn order is formed; later rounds always roll plain initiative. */
  export type BattleOpening = { kind: 'initiative' } | { kind: 'teamFirst'; team: number } | { kind: 'surprise'; team: number };
  ```
  and `opening?: BattleOpening` on `RulesConfig` (absent means `initiative`). The doc comment says it is read only at battle construction.
- [src/rules/initiative.ts](src/rules/initiative.ts):
  - Give `rollInitiative` an optional `include(combatantIndex)` filter, so only those combatants roll and draw tiebreaks. The default is every living combatant, and today's behaviour is byte-identical.
  - Add `applyOpening(state, die, opening)`:
    - `initiative`: works as `applyInitiative` does today.
    - `teamFirst`: rolls everyone, so the RNG sequence matches today. Then it stable-partitions the entries so `opening.team` comes first and each side keeps its rolled order.
    - `surprise`: rolls only `opening.team`'s living combatants.
    - It throws if the opening's team has no combatant.
- [src/rules/battle.ts:40](src/rules/battle.ts#L40): call `applyOpening(state, config.initiativeDie, config.opening ?? { kind: 'initiative' })`. Update the doc comment.
- Edge cases need no special handling:
  - A `startingBlock` trait's block is still round-1 block, so a surprised combatant's opening block clears at their round-2 turn start.
  - Slot expiry keys off `turnNumber`.
  - The surprising side can get a double turn (last in round 1, first in round 2). That's expected, as ADR 0008 already allows.

### Content / Session / Server
- [src/content/modes.ts](src/content/modes.ts): add `export const MODE_OPENINGS: Record<Mode, BattleOpening>`, where `pve` and `coop` are `{ kind: 'teamFirst', team: 0 }` and `pvp` is `{ kind: 'initiative' }`. Add a `PLAYER_TEAM = 0` constant beside `ADDED_ENEMY_TEAM`.
- [src/session/battle-session.ts:72](src/session/battle-session.ts#L72) `createBattleSession(mode, …)`: pass `{ opening: MODE_OPENINGS[mode], ...config }`, so an explicit `config.opening` still wins.
- [src/server/room-runtime.ts:434](src/server/room-runtime.ts#L434) `start()`: give `sessionFor` an optional 4th argument, `opening`. The default implementation passes `{ ...this.rulesConfig, opening }`, and `start()` passes `MODE_OPENINGS[room.mode]`. Existing test overrides that take 3 arguments keep working.

### Sim (balance)
- [src/sim/balance.ts](src/sim/balance.ts):
  - Add `opening?: BattleOpening` to `BalanceMatchup`. `runBalance` merges it into the matchup's `RulesConfig` the same way it merges `comboScope`.
  - Add `opening: BattleOpening` to `MatchupReport`, defaulting to `initiative`, and carry it through `deriveMatchup` and `mergeBalanceReports` as `comboScope` is carried. Old reports without the field read as `initiative`.
  - The seat swap only reorders seats and keeps team numbers, so "team 0" stays the same side in swapped games. The first-mover metric (`initial.activeIndex`'s team) still holds: under teamFirst or surprise it is always the opening team.
- [src/sim/summary.ts](src/sim/summary.ts):
  - Next to `comboScope` on each matchup's header line, print the opening: "opening: initiative", "team 0 first" or "team 1 surprises".
  - Reword the request-level line "The first mover is the team that wins round 1's initiative" so it doesn't assume a plain roll.
- [src/sim/presets.ts](src/sim/presets.ts): set `opening: { kind: 'teamFirst', team: 0 }` on `pve-warden-vs-queen` and `coop-queen-and-spiders` so they match the live game. Change `underBothProfiles` to accept and pass the opening through.
- `src/cli/balance.ts`: if it validates the request shape from stdin or a file, accept and check `opening`. The team must be one of the matchup's teams.

### CMS Balance Lab
- [src/cms/src/lib/balance-draft.ts](src/cms/src/lib/balance-draft.ts):
  - Add `opening?: BattleOpening` to `BalanceDraft` (absent means initiative). `emptyBalanceDraft` leaves it unset.
  - `draftToRequest` writes it on each matchup, and `requestToDraft` reads it back.
  - `bothProfilesName`'s `withoutProfile` key includes `opening`.
  - `validateBalanceDraft` checks that `opening.team` is 0 or 1. Its error goes under the field key `opening`.
- [src/cms/src/lib/components/BalanceForm.svelte](src/cms/src/lib/components/BalanceForm.svelte):
  - Add an **Opening round** select between the teams grid and Seeds. It stays outside "Advanced" because it's a main toggle. Options:
    - Initiative roll (PvP)
    - Team 0 goes first (PvE / co-op)
    - Team 1 goes first
    - Team 0 surprises
    - Team 1 surprises
  - The select's value is a string (`initiative`, `first:0`, `surprise:1`, …), mapped by a `setOpening` helper, as `setComboScope` does today.
  - A one-line hint explains the choice, e.g. "Team 1 skips round 1; everyone rolls from round 2."
  - `loadPreset` clears `draft.opening` when the preset has none, as it does for `comboScope`.
- Results need no change: they render the Sim Markdown summary, which will now show the opening.

### Docs
- [CONTEXT.md](CONTEXT.md):
  - Add the term **Opening** (round 1's order: initiative, team first, or **Surprise round**) and say PvE and co-op open with players first.
  - Amend **Initiative**, **Turn order** ("round-1 winner gets the opening draw" now means "the opening's first entry") and **Balance run** (each matchup has an opening, and the report states it).
- New ADR `docs/adr/0013-opening-round.md`. It amends ADR 0008 point 1:
  - The opening is a construction-time `RulesConfig.opening`, stored only through `BattleState.initiative`.
  - teamFirst rolls everyone, so the RNG stays aligned with a plain roll.
  - Surprise rolls only the surprising team.
  - Rejected options: a fixed seat order for players first, and a stored "surprised" flag on combatants.

## Tests (TDD, red first)
- `test/initiative.test.ts`:
  - teamFirst puts team 0 first and keeps each side's rolled order.
  - teamFirst consumes the same RNG as a plain roll.
  - Surprise rolls only the surprising team, and the surprised side's first `TurnStarted` is in round 2.
  - Round 2's `InitiativeRolled` includes everyone.
  - An opening team with no combatants throws.
- `test/battle.test.ts`: `createBattleSession('pve' | 'coop')` opens with a team-0 combatant across a range of seeds, and `pvp` is unchanged.
- `test/room-runtime.test.ts`: a pve room opens on the human.
- `test/balance.test.ts`:
  - A matchup's opening reaches the battles, so under surprise team 0 is always the first mover.
  - The report carries `opening`, and merging keeps it.
- `src/cms/src/lib/balance-draft.test.ts`: draft ↔ request round-trip with an opening, and both-profiles pairing with an opening.
- `BalanceForm.svelte.test.ts`: picking "Team 1 surprises" sets `draft.opening`.
- Existing tests that pin a pve/coop round-1 order from a seed may shift. Check each one and update it only where the new rule explains the change.

## Verification
1. Run `pnpm verify`: type checks, root and CMS tests, content validation, builds, and the balance smoke run over the presets.
2. Run `pnpm run balance pve-warden-vs-queen` and check that the summary says "team 0 first" and the first-mover share is 100% team 0.
3. In the CMS Balance Lab:
   - Load the pve preset, then switch to "Team 1 surprises" and run a small set of seeds (e.g. 20). Check that the report shows the opening and team 1 as the first mover in every game.
   - Re-run that report from history and check the opening reloads into the form.
4. Start a PvE game in the client and confirm the player always takes the first turn.
