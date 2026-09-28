# Map: Chance Cards

Label: wayfinder:map

## Destination

An implementation-ready spec for **Chance cards** (`.scratch/chance-cards/spec.md`): the Roll effect and the self-harm effect in content and rules, roll events through session and client, Turn-planner expected-value reasoning, card-editor authoring, balance-run roll metrics, card-face and roll presentation, and a starter set of 2–3 Chance cards. Every decision is locked, and the spec is ready to slice into build tickets. No code.

## Notes

- Domain: game content, rules and AI. Every session consults the `grilling` and `domain-modeling` skills, works in the CONTEXT.md vocabulary (Chance card, Roll, Card (canonical), Turn planner, Belief state, Balance run) and respects ADRs 0001, 0004, 0005 and 0006.
- Rolls must draw from the battle's seeded `rngState` so replay stays deterministic. Rules and Sim keep their determinism lint rules.
- Settled while charting:
  - A **Chance card** is not a third kind of card. It is a card whose `action` effects include a **Roll** effect. The `action` xor `synergy` contract stands.
  - Outcomes are per card: all-or-nothing (failure does nothing) or success/failure branches (failure is weaker or a backfire). Scaled outcomes (roll value × amount) are not in v1.
  - The die is a visible die of a stated size with a target number ("d6, hits on 4+"), shown to every player. Energy is spent whatever the result.
  - A Roll appears only in `action` effects: not in synergy combo effects or fallbacks, and never nested.
  - Backfire uses a new effect that harms its own source (a self-harm effect), not per-effect target overrides.
  - The Turn planner reasons on **expected value**: at a Roll it branches into every outcome and weights the scores by probability.
  - In scope: the rules mechanic, card-editor authoring, planner awareness, balance-run roll metrics, a plain roll readout in the battle UI, and 2–3 starter cards.

## Decisions so far

<!-- one line per closed ticket: - [title](issues/NN-slug.md): gist -->

- [Roll effect schema and resolution](issues/01-roll-effect-schema.md): `{ kind: 'roll', sides, hitsOn, success, failure? }` in `action` only, at most one per card and mixed with other effects in list order. One rng step per roll. Aim looks through branches. `DieRolled` event (public). A rules-internal forced-outcome seam for the planner. A card stops resolving once the battle is decided. The term is **Hit number**, not "target number".
- [Self-harm effect for backfires](issues/02-self-harm-effect.md): `loseHp` (**HP loss**): HP only, skips block, never scaled, can kill its source, `action` only (unconditionally or inside a Roll branch). A card stops once its player is dead, and the turn passes on. `DamageDealt` gains a required `cause` (`damage`/`poison`/`hpLoss`), and the balance poison tally keys off it.
- [Expected-value search under a node budget](issues/03-expected-value-search-research.md): exact expectimax over a memoized DAG, two outcomes per Roll at one budget unit each, and a key→value memo. Sampling and expected-effect substitution are rejected. `PlanScore` needs an expectation rule.
- [Planner chance nodes and their budget cost](issues/04-planner-chance-nodes.md): prototyped. Expectimax with forced success/failure outcomes, backed up over the merged DAG, with strict outcome-first expectation of `PlanScore`. A Roll costs 2 budget units, expanded all-or-nothing. The budget stays at 2000, and the Belief state doesn't change. It wins about 5 points more than the current planner in 1v1 and is identical without Rolls. ADR 0007.
- [Chance card face and roll readout](issues/05-card-face-and-roll-readout.md): prototyped, variant B. Die badge on the art (Hit number, die size, odds %) with branch lines by face range ("4–6: Deal 12 / 1–3: Lose 3 HP"). The result die (green hit, red miss) sits on the roller's center play slot until their next card. `DieRolled` holds 900 ms (the animator gains per-event durations). Log: "Varra: d6 → 5 (4+) HIT".
- [Card-editor authoring for Roll](issues/06-editor-roll-authoring.md): the Action mode becomes an ordered effect list (plain effects or one Roll, whose branches hold plain effects). Synergy stays single-effect. Adds "Draw" and "Lose HP" types. Loading never drops effects silently. Roll and Lose HP are offered only where they're legal, with field errors mirroring `validateContent` as the backstop. An out-of-range Hit number is an error, never clamped. An unticked failure branch keeps its contents. Odds show as an inline hint ("4+ · 50%").
- [Balance-run roll metrics](issues/07-balance-roll-metrics.md): `perCardRolls[card][die]` holds integer counts `{ rolls, hits, hitWins, missWins }` folded from `DieRolled`, so merges stay exact. The report gives hit rate against exact stated odds with a Wilson CI, and win rate after a hit vs after a miss (correlational). The fold splits `DamageDealt` by `cause`, adding per-class HP loss taken per round. The Markdown gets a Rolls table and an HP-loss column, each only when non-empty. `verify` must roll at least once. Rng bias is checked by a rules unit test.
- [Starter Chance cards](issues/08-starter-chance-cards.md): Wild Swing (d6 3+: Deal 10), Reckless Blow (d6 4+: Deal 15 / Lose 3 HP) and Gambit Guard (Block 3, then d4 3+: Block 4 + Draw 1), all cost 1 with Moon art. Priced by expected value per energy against Attack/Defend. New `warden_chance` deck and `chance-warden` preset (vs standard Warden, both profiles, in `verify`); shipped decks unchanged. Accepted if planner win rate is 45–55%, else retune in the build.
- [The `rules` profile and Roll cards](issues/10-rules-profile-and-roll-cards.md): no change. The pass order plays a Chance or HP-loss card like any action card, whatever its odds or its own HP, self-kill included. One pass-order test pins this.
- [Verify and integration coverage for Roll cards](issues/11-verify-and-integration-coverage.md): no change to `verify`, the bundle scan or ADR 0004; everything lands in existing steps. Adds a Reckless Blow-shaped editor→catalog→`resolve()` round trip on the real rng (branch named by `success` fires, the other doesn't); an editor round trip of Gambit Guard and Reckless Blow shapes; replay coverage of a hit and a miss, plus a byte-identical replay with a planner seat holding Chance cards (forced outcomes never touch real `rngState`); `DieRolled` unredacted for every seat; shipped-content pins on ids and shapes, not amounts. Client readout is tested in its own build tickets.
- [Assemble the Chance cards spec](issues/09-assemble-spec.md): [spec.md](spec.md) is written and `ready-for-agent`. It covers every resolved ticket, organised by seam (content, rules, planner, `rules` profile, editor, client, balance, starter content), plus testing, out of scope and a suggested slicing order. No gaps surfaced, and no tickets remain.

## Not yet specified


## Out of scope

- Roll modifiers (statuses or classes that adjust rolls, e.g. "Lucky") and rerolls: a later effort built on this mechanic.
- Dice animation beyond a plain roll readout.
- Card rules text in the card editor's Live Preview (and sharing `describeEffects` with the editor): an editor feature for every card, not a Roll feature ([Card-editor authoring for Roll](issues/06-editor-roll-authoring.md)).
- Rolls inside synergy combo effects or fallbacks, and nested Rolls: v1 keeps Roll to `action` effects, so the timing questions (whose roll, shown when) never arise.
- Scaled outcomes (roll value feeding an effect amount): v1 outcomes are fixed branches.
- A `rules`-profile guard against certain self-kill (skipping a card whose unconditional HP loss ≥ current HP): no card has an unconditional HP-loss cost yet. Reopen when one ships ([The `rules` profile and Roll cards](issues/10-rules-profile-and-roll-cards.md)).
