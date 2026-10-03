# 08: Starter Chance cards

Type: grilling
Status: resolved
Blocked by: 01, 02

## Question

Which 2–3 Chance cards ship first, with exact numbers?

- For each: id, name, colour, action cost, die and target number, success and failure branches, exhaust or not, and art family/tier (or placeholder art).
- Together they should cover both outcome shapes (all-or-nothing, and a success/failure branch with a backfire) and stress-test the schema.
- Which decks and classes they go into, if any, and how "powerful" is judged against the existing cards (e.g. expected damage per energy compared with Attack).

## Comments

**From Self-harm effect for backfires (02).** Backfires use `loseHp` (skips block, unscaled, can kill its source; `action` only, unconditionally or inside a Roll branch). A self-`frail` backfire also works with the existing `frail` effect, which lands on its source.

**From Planner chance nodes and their budget cost (04).** The prototype used four throwaway Roll cards (Wild Swing, Reckless Blow, Gambit Guard, Desperate Gamble; see `src/sim/chance-nodes.PROTOTYPE.ts` on branch `prototype/planner-chance-nodes`). The expectimax planner played Desperate Gamble (0 cost, d6 6+ → 20 damage, else lose 3 HP) far more than the current planner (0.85 vs 0.45 play rate). In pvp it chose Gambit Guard (d4 3+ → block 10, else block 2) less than plain Defend. These can serve as a sanity check on "powerful" and as a harness for trying out the starter numbers.

**From cms authoring for Roll (06).** The editor authors an Action card as an ordered effect list: plain effects, plus at most one Roll whose branches hold plain effects (including "Draw" and "Lose HP"). A starter card can mix an unconditional cost or draw with its Roll, or put several effects in a branch, and still be authored in the editor.

**From Balance-run roll metrics (07).** The `verify` smoke run must include a matchup that rolls, and the smoke test asserts `rolls > 0`. If this ticket puts no Chance card in a shipped deck used by the presets, the spec adds a `chance` preset (e.g. a Warden deck with the starter cards, under both profiles). Say which applies.

## Answer

Three starter Chance cards. They ship in a new `warden_chance` deck measured by a new `chance-warden` preset, and no shipped deck changes.

**Pricing rule.** Expected value per energy, compared with the same-role baseline (Attack for 6 damage, Defend for 5 block):

- An all-or-nothing card aims for about 110% of baseline.
- A backfire card aims for baseline plus its expected HP loss.
- A Draw counts as roughly one card's worth.

> **Superseded in the build ([ticket 21](21-starter-chance-cards-and-preset.md)).** The rule overrates what the dice cost: at the amounts in the table below, the Chance deck won 86% against the standard Warden under the planner. The cards ship retuned to Wild Swing Deal 8, Reckless Blow Deal 13 / Lose 5 HP and Gambit Guard Block 2 (dice and Hit numbers unchanged), at 50.6% (47.5–53.7%). A hit that clears a Defend's block is worth more than its expected damage. Price new Chance cards by Balance run against the 45–55% band, using this rule only as a starting point.

| id              | name          | colour | cost | exhaust | action (in list order)                                                   | EV                        | art         |
| --------------- | ------------- | ------ | ---- | ------- | ------------------------------------------------------------------------ | ------------------------- | ----------- |
| `wild_swing`    | Wild Swing    | red    | 1    | no      | Roll d6, Hit number 3: Deal 10 (miss does nothing)                       | 6.67 dmg (111% of Attack) | Moon_Card 2 |
| `reckless_blow` | Reckless Blow | red    | 1    | no      | Roll d6, Hit number 4: Deal 15 / failure: Lose 3 HP                      | 7.5 dmg, 1.5 HP lost      | Moon_Card 7 |
| `gambit_guard`  | Gambit Guard  | blue   | 1    | no      | Block 3, then Roll d4, Hit number 3: Block 4, Draw 1 (miss adds nothing) | 5 block + 0.5 draw        | Moon_Card 4 |

- **Shape coverage.** Wild Swing is plain all-or-nothing. Reckless Blow is a success/failure card with a `loseHp` backfire. Gambit Guard is a d4 self-targeted Roll with an unconditional effect before it and two effects in its branch. It plays as a weaker failure without an authored failure branch.
- **Art.** Moon is the Chance-card family, so the three read as a set. The tiers are cosmetic placeholders.
- **Deck `warden_chance`** ("Warden (Chance)"). It keeps the Warden's 9 cards and role split: Wild Swing ×2, Reckless Blow ×1, Gambit Guard ×2, Defend ×1, Bulwark, Shield the Fallen ×2. No class changes. The Thief may adopt it later in a class-design effort.
- **Preset `chance-warden`.** Warden (`deckId: warden_chance`) vs Warden (standard deck), under both profiles, with the shared seeds and turn cap. It's a clean A/B against `pvp-warden-mirror`. `verify`'s smoke run includes it, which satisfies `rolls > 0` (see Balance-run roll metrics, ticket 07).
- **Acceptance.** Under the planner profile, the Chance deck's win rate against the standard Warden must be between 45% and 55%. If it lands outside that band, the build ticket retunes the amounts without reopening the spec. Rules-profile results are reported, not gated.
