Status: ready-for-agent

# Chance cards

Map: [map.md](map.md) · ADR: [0007 — The Turn planner averages over Roll outcomes](../../docs/adr/0007-turn-planner-averages-over-roll-outcomes.md) · Research: [Expected-value search under a node budget](issues/03-expected-value-search-research.md)

## Problem Statement

Every card in the game has a fixed result: play Attack and 6 damage lands. Nothing a player does carries risk, so every turn is solved by arithmetic, and there's no way to trade a sure thing for a bigger but uncertain one. Designers can't author a gamble, and the AI couldn't weigh one if they did. The Turn planner's search assumes each play has one outcome. The editor stores one effect per card mode and silently drops extra effects on load. The Balance run has no idea how luck affects a matchup.

## Solution

A **Chance card** is a card whose `action` effects include a **Roll**: one visible die of a stated size (d4–d20) against a **Hit number** ("d6, hits on 4+"). The Roll fires its success branch on a hit, and on a miss it fires either nothing (all-or-nothing) or a failure branch (weaker, or a backfire). Backfires use a new **HP loss** effect (`loseHp`), which harms its own source. The roll is drawn from the battle's seeded `rngState`, so replay stays deterministic. Energy is spent whatever the result. A Chance card is not a third kind of card: the `action` xor `synergy` contract stands.

Around that mechanic:

- **Turn planner.** It values a Roll as the probability-weighted average of the best plan after each outcome (expectimax, ADR 0007).
- **Card editor.** It authors ordered Action effect lists with at most one Roll.
- **Balance run.** It reports per-card roll outcomes and HP loss taken.
- **Battle screen.** It shows a die badge on the card face and a hit/miss die on the roller's center play slot.
- **Starter cards.** Wild Swing, Reckless Blow and Gambit Guard ship in a new `warden_chance` deck, measured by a new `chance-warden` preset.

## User Stories

1. As a player, I want some cards to gamble a bigger effect on a die roll, so that I can choose between a sure thing and a risk.
2. As a player, I want a Chance card to show its die, Hit number and odds on its face, so that I know the gamble before I play it.
3. As a player, I want the card face to list what each range of die faces does ("4–6: Deal 12 / 1–3: Lose 3 HP"), so that the outcomes read at a glance.
4. As a player, I want every roll shown to everyone, with the face rolled and whether it hit, so that I trust the dice and can follow other players' turns.
5. As a player, I want the roll to hold on screen briefly before its effects play, so that I see the result before the damage lands.
6. As a player, I want the battle log to record each roll ("Varra: d6 → 5 (4+) HIT") and each HP loss ("Varra loses 3 HP"), so that I can review what happened.
7. As a player, I want a backfire's HP loss to be exactly the printed number, skipping my block and ignoring my statuses, so that the cost on the card is the cost I pay.
8. As a player, I want a win I've already earned to stand even if the rest of my card would backfire, so that a killing blow is never undone by its own card.
9. As a player, I want the turn to pass straight on if my own backfire kills me while my team fights on, so that the battle doesn't stall.
10. As a player facing an AI, I want the AI to weigh a Chance card by its odds without seeing the roll coming, so that it gambles sensibly and fairly.
11. As a developer, I want every roll to take exactly one step from the battle's `rngState`, so that replay stays byte-identical.
12. As a developer, I want the planner's forced outcomes never to move the real `rngState`, so that an AI seat's search can't change a replay.
13. As a developer, I want the planner's behaviour unchanged when no Roll cards are in play, so that shipping this moves no existing balance numbers.
14. As a developer, I want `validateContent` to reject a malformed Roll or a misplaced HP loss with an actionable error, so that bad content never reaches a battle.
15. As a designer, I want to author a Roll in the card editor (die size, Hit number, success list and optional failure list), so that I can make Chance cards without hand-editing JSON.
16. As a designer, I want an Action card to hold an ordered list of effects, including Draw and Lose HP, so that a card like "Block 3, then roll for more" is expressible.
17. As a designer, I want the editor never to drop an effect it can't show, so that loading and saving a card never loses content.
18. As a designer, I want the editor to show the odds next to the Hit number, so that I can price a card while authoring it.
19. As a designer, I want the editor to keep a failure branch's contents when I untick it, so that toggling it loses nothing.
20. As a designer, I want a Balance run to report each Chance card's hit rate against its stated odds, with a confidence interval, so that I can see how the dice actually fell.
21. As a designer, I want a Balance run to report the win rate after a hit and after a miss, so that I can see how much a roll swings games.
22. As a designer, I want HP loss taken per round per class reported apart from poison and damage, so that backfire costs are visible and not miscounted.
23. As a designer, I want a `chance-warden` preset that A/B-tests the Chance deck against the standard Warden, so that I can judge the starter cards' strength.
24. As a developer, I want `verify` to exercise at least one real roll, so that a change that breaks Rolls fails the build.

## Implementation Decisions

### Content and validation

From [Roll effect schema and resolution](issues/01-roll-effect-schema.md) and [Self-harm effect for backfires](issues/02-self-harm-effect.md).

- **Roll effect.** `{ kind: 'roll', sides, hitsOn, success: Effect[], failure?: Effect[] }`. `sides` ∈ {4, 6, 8, 10, 12, 20}. A hit means face ≥ `hitsOn`, with 2 ≤ `hitsOn` ≤ `sides`. There are no other comparisons. An absent `failure` means all-or-nothing.
- **HP loss effect.** `{ kind: 'loseHp', amount }`, with `amount` an integer ≥ 1 and no `duration`.
- **Placement.** Both appear only in `action`, never in a synergy `effect` or `fallback`. A card has at most one Roll, and Rolls are never nested. A card may mix a Roll with unconditional effects, which fire strictly in list order (e.g. `[block 3, roll{…}]`). A branch may hold any existing effect kind, plus `loseHp`.
- **`validateContent` rules.**
  - Roll or `loseHp` in a synergy combo effect or fallback: rejected with an actionable error.
  - More than one Roll, or a nested Roll: rejected.
  - `sides` outside the set, or `hitsOn` not an integer in range: rejected.
  - `success` empty, or `failure` present but empty: rejected (never normalised).
  - Branch effects are validated like any other effect.
  - Identical branches are not checked.
- **Vocabulary.** The field and term is **Hit number** (`hitsOn`), never "target number"; _target_ always means a combatant. CONTEXT.md already carries Chance card, Roll, Hit number and HP loss.

### Rules resolution

From [Roll effect schema and resolution](issues/01-roll-effect-schema.md) and [Self-harm effect for backfires](issues/02-self-harm-effect.md).

- **Rolling.** Each Roll takes exactly one `nextRandom(state.rngState)` step whatever the outcome, at its place in the effect list (so a reshuffle from an earlier draw in the same card has already advanced the chain). The face is `floor(value × sides) + 1`.
- **Event.** `DieRolled { combatantIndex, cardId, sides, hitsOn, value, success }`, emitted after `CardPlayed` and before the branch's effects. It is public: `redactEventsForViewer` passes it through unchanged.
- **Aim.** `aimOf` looks through a Roll into both branches, alongside the card's unconditional effects. The existing precedence stands (enemy beats ally, then nothing). HP loss never contributes aim. The one target chosen at play time is used by whichever branch fires.
- **Dead target.** If the chosen target has died by the time a branch fires, that branch's single-target effects fizzle, as explicit dead targets do today. The roll still happens and is shown.
- **Draw in a branch** draws normally: from the real deck in play, and from the Belief state's deck during planning.
- **HP loss resolution.** The source loses `amount` HP directly. It skips block (like a poison tick) and is not scaled by `strength`, `frail` or any status. It can kill its source.
- **`DamageDealt.cause`.** `DamageDealt` gains a required `cause: 'damage' | 'poison' | 'hpLoss'`. Card damage emits `damage`, poison ticks (`src/rules/statuses.ts`) emit `poison`, and HP loss emits `{ sourceIndex = targetIndex = source, amount, blocked: 0, cause: 'hpLoss' }`.
- **Stop rules (all cards, not just Rolls).**
  - **Battle decided:** once one team or none is left alive, a card's remaining effects stop resolving.
  - **Player dead:** once a card's own player is dead, its remaining effects stop, and the phase goes to `TURN_END`, so the next automatic step passes the turn to the next living combatant. The existing handling of the dead stands: `discardHand` skips them, and their staged slot fizzles through `fizzleBrokenCombos`.
  - No shipped card can reach either rule today, so nothing shipped changes.
- **Forced outcomes (planner seam).** This is a rules-internal option on `resolve` (an extra parameter or a `RulesConfig` field) that forces the Roll to success or failure. It never travels on the wire. A forced roll still advances `rngState` by one step and emits `DieRolled` with a representative face: the Hit number on a hit, 1 on a miss.
- **Energy** is spent whatever the result (unchanged play flow).

### Turn planner

From [Planner chance nodes and their budget cost](issues/04-planner-chance-nodes.md), recorded as ADR 0007, and grounded in [Expected-value search under a node budget](issues/03-expected-value-search-research.md).

- **Expansion.** A Roll play is resolved twice, forced to success and to failure, with identical `rngState` and deck state. Its value is the probability-weighted mean of the best value after each outcome. Positions take the max over their plays, with END_TURN always an option scored at the position. The search keeps its depth-by-depth expansion and width cap, then backs values up the DAG (expectimax over the merged DAG).
- **Expectation of `PlanScore`.** This is strict and component-wise: expected outcome (won / not lost / lost) first, then expected weighted value. There is no blending weight.
- **Budget.** One unit per outcome resolve, so a Roll play costs 2. The width cap counts it as 2. A Roll is expanded all-or-nothing, and it is skipped when fewer than 2 units remain. The default budget stays at 2000.
- **Transpositions.** The first-arrival `seen` set becomes a key→node memo shared across outcomes. It stores values, not probability, which lives on the Roll edge. The transposition key is unchanged.
- **Belief state.** No change. **Scoring.** No change: `scoreEndOfTurn` already counts own HP, `alliesLost` and the outcome, so a self-hit or self-kill scores correctly.
- **Without Rolls**, decisions are identical to the current planner (prototype control battle: 20.1% in all three columns).

### The `rules` profile

From [The `rules` profile and Roll cards](issues/10-rules-profile-and-roll-cards.md).

- No change to the pass order. It plays a Chance card, or any card with HP loss, like any other action card: the first affordable one at its first valid target, whatever its odds or its own HP, including a possible self-kill. `passOrderIntent` needs no code change.

### Card editor

From [cms authoring for Roll](issues/06-editor-roll-authoring.md).

- **Draft shape (`card-draft.ts`).** The Action mode becomes an **ordered effect list**: add, remove and reorder. Each item is either a plain effect or a Roll draft: `sides`, `hitsOn`, `success` list, `failure` list and a `failureEnabled` flag. Branch items are plain effects only. The Synergy fallback and combo stay single-effect. An Action card with no effects is an error ("An Action card needs at least one effect").
- **New effect types.** "Draw" (`draw`, `amount`) and "Lose HP" (`loseHp`, `amount` ≥ 1).
- **No silent drops.** Today `canonicalCardToDraft` reads only `action[0]` and `synergy.fallback[0]`. Loading must now keep every effect. Anything the draft can't hold (e.g. a Synergy fallback with more than one effect) loads as an actionable field error.
- **Roll controls.**
  - Die size: a select (d4, d6, d8, d10, d12, d20).
  - Hit number: an integer input, with an inline odds hint ("hits on 4+ · 50%").
  - Failure branch: a checkbox, "Failure branch (weaker effect or backfire)".
  - A new Roll defaults to d6, 4+, success `[Deal 6]` and no failure branch.
- **Keeping values.** When the die shrinks below the Hit number, the value is kept and the field shows an error. It is never clamped. An unticked failure branch keeps its contents in the draft and omits them on save.
- **Menu filtering.** Validation is the backstop.
  - Roll: offered in the Action list only, and only while the card has none.
  - Lose HP: offered in the Action list and in Roll branches.
  - Branch menus never offer Roll.
  - Synergy fallback and combo menus offer neither.
- **Field errors** mirror every `validateContent` Roll rule, pinned by list-index paths (e.g. `action.effects[1].hitsOn`, `action.effects[1].success[0].params.damage`):
  - "A Roll needs at least one success effect"
  - "Hit number must be between 2 and {sides}"
  - "Die size must be d4, d6, d8, d10, d12 or d20"
  - "A card may have only one Roll"
  - "Rolls can't be nested"
  - "Roll / Lose HP can't be a Synergy effect — move it to an Action card"
  - "Add a failure effect or untick the failure branch"

### Battle client

From [Chance card face and roll readout](issues/05-card-face-and-roll-readout.md) (prototype variant B).

- **Card face** (hand and center play alike).
  - A die badge sits over the art's top-right corner. The glyph matches the die size (d4 triangle, d6 square, d8 diamond, larger dice hexagonal) and carries the Hit number ("4+"). The die size ("d6") and the rounded success odds (`(sides − hitsOn + 1) / sides`, e.g. "50%") sit underneath.
  - The summary lists unconditional effects first ("Draw 1"), then the success face range ("4–6: Deal 12", or "6: Deal 20" when `hitsOn` = `sides`), then the failure range if a failure branch exists ("1–3: Lose 3 HP").
  - HP loss reads "Lose N HP". `describeEffects` (`src/client/battle-view-model.ts`) gains Roll and `loseHp` wording.
- **Roll readout.**
  - On `DieRolled`, the roller's center play slot gets a result die: the same glyph, green for a hit and red for a miss, showing the face value, with "4+ hit" or "4+ miss" under it.
  - The die stays until that combatant's next `CardPlayed`. It's client-side history like `LastPlayedCards`, not server state.
  - No panel float for the roll itself. Branch effects float as usual, and HP loss floats "-N" on the roller's own panel.
- **Timing.** `DieRolled` holds 900 ms before the branch effects play (other events: 600 ms). The event-batch animator gains per-event durations in place of one fixed `perEventMs`.
- **Battle log.** `DieRolled` reads "<name>: d6 → 5 (4+) HIT" / "… MISS". HP loss reads "<name> loses N HP". `describeEvent` needs combatant names, which the view model supplies.
- **View model.**
  - `CenterPlaySlot` 'played' gains an optional roll (`sides`, `hitsOn`, `value`, `success`), folded from played `DieRolled` events and cleared by that combatant's next `CardPlayed`.
  - Hand and center-play card faces get badge data (`sides`, `hitsOn`, `odds`) and the face-range lines.
  - All of it is pure, with the Konva layer (ADR 0005) drawing it.

### Balance run

From [Balance-run roll metrics](issues/07-balance-roll-metrics.md).

- **Totals.** `perCardRolls[cardId][die]`, with the die keyed as `"d6/4+"`, holds `{ rolls, hits, hitWins, missWins }`, all integers. It is folded from `DieRolled` alone: `rolls++` and `hits++` on `success`, and at battle end each roll counts toward `hitWins` or `missWins` when its roller's team won (draws count as not won). `addTrees` merges it exactly. A card whose die changed between merged runs shows as two die rows and is never blended. Only cards that rolled appear.
- **Report.** For each card and die:
  - `hitRate`, and `statedHitRate` (exact, parsed from the die key);
  - a Wilson 95% interval on `hitRate`;
  - `winRateAfterHit` and `winRateAfterMiss` (per roll, correlational).

  Nothing is flagged when the stated odds fall outside the interval.

- **Cause split.** `foldMetrics` switches on `DamageDealt.cause` (replacing the `sourceIndex === targetIndex` poison test at `src/sim/balance.ts:307`):
  - `damage`: damage dealt and block absorbed, as now;
  - `poison`: poison taken;
  - `hpLoss`: a new `ClassTotals.hpLoss`, reported as `hpLossPerRound`. It never counts as damage dealt.

  There is no per-card HP-loss metric.

- **Markdown.** A **Rolls** table after the card table (Card | Die | Rolls | Hit rate | Stated | 95% CI | Win rate after hit | Win rate after miss), with a correlational note. It is left out when the matchup made no rolls. The class table gains "HP loss taken / round" only when some class took HP loss. Existing preset summaries don't change.
- Planner node use per decision stays out of the report (ADR 0007).

### Starter content

From [Starter Chance cards](issues/08-starter-chance-cards.md).

- **Pricing rule.** Expected value per energy against Attack (6 damage) and Defend (5 block):
  - an all-or-nothing card aims for about 110% of baseline;
  - a backfire card aims for baseline plus its expected HP loss;
  - a Draw counts as roughly one card.
  - **Superseded in the build (ticket 21).** Measured play showed the rule overrates what the dice cost: at the amounts below, the Chance deck won 86% against the standard Warden. Chance cards ship retuned to Wild Swing Deal 8, Reckless Blow Deal 13 / Lose 5 HP and Gambit Guard Block 2 (dice and Hit numbers unchanged), which lands 50.6% (47.5–53.7%). A hit that clears a Defend's block is worth more than its expected damage says, so price new Chance cards by Balance run against the 45–55% band, using this rule only as a starting point.

| id              | name          | colour | cost | exhaust | action (in list order)                                         | EV                   | art         |
| --------------- | ------------- | ------ | ---- | ------- | -------------------------------------------------------------- | -------------------- | ----------- |
| `wild_swing`    | Wild Swing    | red    | 1    | no      | Roll d6, 3+: Deal 10 (miss does nothing)                       | 6.67 dmg             | Moon_Card 2 |
| `reckless_blow` | Reckless Blow | red    | 1    | no      | Roll d6, 4+: Deal 15 / failure: Lose 3 HP                      | 7.5 dmg, 1.5 HP lost | Moon_Card 7 |
| `gambit_guard`  | Gambit Guard  | blue   | 1    | no      | Block 3, then Roll d4, 3+: Block 4, Draw 1 (miss adds nothing) | 5 block + 0.5 draw   | Moon_Card 4 |

- **Deck `warden_chance`** ("Warden (Chance)"). It keeps the Warden's 9 cards and role split: Wild Swing ×2, Reckless Blow ×1, Gambit Guard ×2, Defend ×1, Bulwark, Shield the Fallen ×2. No shipped deck or class changes.
- **Preset `chance-warden`** (`src/sim/presets.ts`). Warden (`deckId: warden_chance`) vs Warden (standard deck), under both profiles, with the shared seeds and turn cap: a clean A/B against `pvp-warden-mirror`. It joins the `verify` smoke run.
- **Acceptance.** Under the planner profile, the Chance deck's win rate against the standard Warden must be 45–55%. Outside that band, the build retunes amounts without reopening the spec. Rules-profile results are reported, not gated.

## Testing Decisions

Tests check external behaviour at each seam (events out of `resolve`, draft ↔ canonical, report totals), not internals. Every check lands inside existing `verify` steps (root tests, editor Vitest). The `verify` script, the bundle-boundary scan and ADR 0004 are unchanged ([Verify and integration coverage for Roll cards](issues/11-verify-and-integration-coverage.md)).

- **Rules unit tests.**
  - Roll resolution: list order, `DieRolled` placement and payload, one rng step per roll (hit or miss).
  - Both branches, via the forced-outcome seam; all-or-nothing misses; a dead target fizzling a branch.
  - The battle-decided and player-dead stop rules, and HP loss (skips block, unscaled, can kill).
  - `DamageDealt.cause` on all three sources.
  - `aimOf` through branches.
  - An rng-bias test: many seeds on one die, observed hit rate against stated.
  - Existing tests that build `DamageDealt` fixtures gain `cause`.
- **Content validation.** Every `validateContent` rule above has a rejecting case.
- **Turn planner.** Expectimax values, strict `PlanScore` expectation, 2-unit budget cost with all-or-nothing skip, and memo sharing across outcomes. Decisions without Rolls are identical to today.
- **`rules` profile** (`test/enemy-policy.test.ts`). One pass-order test: it plays a Chance card from the action row at its first valid target, including at low HP where the backfire could kill it.
- **Repository round trip** (`test/integration-round-trip.test.ts`). The editor stores save a Reckless Blow-shaped card and a deck. They load through `validateContent` and play once through `resolve()` on the real rng. The test asserts `CardPlayed` → `DieRolled` → the events of the branch that `success` names, and none from the other branch.
- **Editor canonical round trip** (`test/cms-canonical-round-trip.test.ts`). A Gambit Guard shape `[block, roll{d4, 3+, [block, draw]}]` and a Reckless Blow shape load deep-equal to what was saved.
- **Editor draft tests (Vitest).** Ordered list add/remove/reorder, no silent drops on load, an unticked failure branch keeping its contents, no clamping, menu filtering, and every field error at its path.
- **Replay** (`test/replay.test.ts`).
  - The coverage game reaches `DieRolled` with both a hit and a miss.
  - A new test: a battle where a planner-profile AI seat holds Chance cards replays byte-identically. This guards that forced outcomes never move the real `rngState`.
- **Session view** (`test/session-view.test.ts`). `DieRolled` passes through `redactEventsForViewer` unchanged for every seat. `test/protocol.test.ts` gets nothing.
- **Shipped content** (`test/content.test.ts`). The catalog carries the three cards and `warden_chance`. The test pins ids and shapes (die, Hit number, branch effect kinds), never amounts. Art is covered by the existing authored-art test.
- **Balance.** `perCardRolls` folding, exact merges, and the `cause` split (backfires not counted as poison). The Markdown Rolls table and HP-loss column appear only when non-empty. `test/balance-smoke.test.ts` asserts `rolls > 0` on `chance-warden`.
- **Client.** `battle-view-model` tests for badge data, face-range lines, the result die folding and clearing, and log lines. `event-batch-animator` tests for the 900 ms `DieRolled` hold. Both are driven by a fixture `DieRolled`. There is no client end-to-end check.

## Out of Scope

- Roll modifiers (statuses or classes that adjust rolls, e.g. "Lucky") and rerolls.
- Dice animation beyond the plain roll readout.
- Card rules text in the card editor's Live Preview, and sharing `describeEffects` with the editor.
- Rolls inside synergy combo effects or fallbacks, and nested Rolls.
- Scaled outcomes (the roll value feeding an effect amount).
- A `rules`-profile guard against certain self-kill. Reopen when a card with an unconditional HP-loss cost ships.
- Self-poison or other "to self" effects beyond HP loss. `frail` and `strength` already land on their source.
- Moving Chance cards into any class's shipped deck. The Thief may adopt them later in a class-design effort.

## Further Notes

- **Decision record.** The map's [Decisions so far](map.md) links each resolved ticket. Where this spec and a ticket disagree, the ticket's Answer is the source.
- **Prototypes and research** (local branches, not pushed):
  - `research/expected-value-search`: `.scratch/chance-cards/research-expected-value-search.md`.
  - `prototype/planner-chance-nodes`: `src/rules/turn-planner-chance.PROTOTYPE.ts`, the harness `src/sim/chance-nodes.PROTOTYPE.ts`, and runs in `.scratch/chance-cards/prototype-04-runs/`.
  - `prototype/chance-card-face`: `src/client/chance-cards.PROTOTYPE.ts`, run with `pnpm proto:chance-cards` and `?variant=B`.

  Build tickets should reuse their findings, not their code.

- **Prototype results** (1,000 games per cell). Expectimax beat the current planner by about 5 points in 1v1 (e.g. Gambler vs Warden 78.3% → 83.5%), and agreed with a 50k-node oracle on 99.3% of Roll decisions. It used about 30 nodes per decision in 1v1 and about 360 in coop stress (2.2 ms mean, 75 ms worst).
- **Suggested slicing order.**
  1. Rules and content (Roll, HP loss, `cause`, stop rules, validation).
  2. In parallel: planner, editor, balance and client.
  3. Starter content and the preset last, tuned to the 45–55% band.
