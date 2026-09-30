# 21: Starter Chance cards, `warden_chance` deck and `chance-warden` preset

**What to build:** Three Chance cards ship in a new `warden_chance` deck, measured against the standard Warden by a new `chance-warden` Balance-run preset in the `verify` smoke run. The integration tests prove a real roll works end to end: editor stores → `validateContent` → `resolve` on the real rng → replay. No shipped class or deck changes.

| id | name | colour | cost | exhaust | action (in list order) | art |
|---|---|---|---|---|---|---|
| `wild_swing` | Wild Swing | red | 1 | no | Roll d6, 3+: Deal 10 (miss does nothing) | Moon_Card 2 |
| `reckless_blow` | Reckless Blow | red | 1 | no | Roll d6, 4+: Deal 15 / failure: Lose 3 HP | Moon_Card 7 |
| `gambit_guard` | Gambit Guard | blue | 1 | no | Block 3, then Roll d4, 3+: Block 4, Draw 1 (miss adds nothing) | Moon_Card 4 |

Deck `warden_chance` ("Warden (Chance)"): Wild Swing ×2, Reckless Blow ×1, Gambit Guard ×2, Defend ×1, Bulwark, Shield the Fallen ×2.

Spec: [Chance cards](../spec.md), Starter content and Testing Decisions. Decisions: [Starter Chance cards](08-starter-chance-cards.md) and [Verify and integration coverage for Roll cards](11-verify-and-integration-coverage.md).

**Blocked by:** 15 (Turn planner expectimax), 17 (Editor Roll and Lose HP authoring), 18 (Balance-run roll metrics).

**Status:** resolved

- [x] The catalog carries the three cards and the `warden_chance` deck
- [x] `test/content.test.ts` pins ids and shapes (die, Hit number, branch effect kinds), never amounts. Art is covered by the existing authored-art test.
- [x] Preset `chance-warden`: Warden (`deckId: warden_chance`) vs Warden (standard deck), under both profiles, with the shared seeds and turn cap (a clean A/B against `pvp-warden-mirror`)
- [x] `chance-warden` joins the `verify` smoke run, and the balance smoke test asserts `rolls > 0`
- [x] Acceptance: under the planner profile, the Chance deck's win rate against the standard Warden is 45–55%. If it falls outside, retune amounts (following the pricing rule) without reopening the spec. Rules-profile results are reported, not gated.
- [x] Repository round trip: the editor stores save a Reckless Blow-shaped card and a deck, which load through `validateContent` and play once through `resolve()` on the real rng. The test asserts `CardPlayed` → `DieRolled` → the events of the branch `success` names, and none from the other branch.
- [x] Replay: the coverage game reaches `DieRolled` with both a hit and a miss
- [x] The `verify` script, the bundle-boundary scan and ADR 0004 are unchanged
- [x] `verify` passes

## Comments

- **Content:** `wild_swing`, `reckless_blow`, `gambit_guard` appended to `src/content/data/cards.json` (art `Moon_Card` tiers 2, 7, 4; `synergyCost` 1, as every shipped card carries one) and deck `warden_chance` ("Warden (Chance)", description "A protector who trusts the dice.") to `decks.json`. No class uses it as its default deck.
- **Retuned amounts (shapes unchanged).** The decision-08 numbers put the Chance deck at 86.1% (83.8–88.1%) under the planner. Isolating one card at a time showed Wild Swing drove it (two copies alone: 81%): against a 5-block Defend, a 10-damage hit is worth much more than its 111% EV says. Retuned on seeds 0–499 and cross-checked on seeds 500–1499:
  | card | shipped |
  |---|---|
  | Wild Swing | Roll d6, 3+: Deal **8** (EV 5.33, 89% of Attack) |
  | Reckless Blow | Roll d6, 4+: Deal **13** / failure: Lose **5** HP (EV 6.5 dmg, 2.5 HP lost) |
  | Gambit Guard | Block **2**, then Roll d4, 3+: Block 4, Draw 1 (EV 4 block + 0.5 draw) |
  The pricing rule's EV targets and the 45–55% band can't both be met with these shapes; the band wins, per the ticket. Win rate moves in big steps per point of damage (Wild Swing 7 / 8 / 9 alone: 37% / 57% / 72%), so these values are about as fine as it gets.
- **Acceptance (`npm run balance -- chance-warden`, seeds 0–499 ×2 seats = 1000 games per profile):**
  - Planner: Chance deck wins **50.6% (95% CI 47.5–53.7%)**. Seeds 500–1499 (2000 games): 50.7% (48.5–52.9%).
  - Rules (reported, not gated): 34.3% (31.4–37.3%). The rules profile plays the Chance cards worse.
  - Hit rates match the stated odds (planner: Wild Swing 67.0% vs 66.7%, Reckless Blow 51.0% vs 50%, Gambit Guard 49.8% vs 50%). 0 rejections, 0 stalls.
- **Preset:** `chance-warden` in `src/sim/presets.ts` (seat 0 `deckId: 'warden_chance'`, seat 1 the standard deck, `SEEDS`/`TURN_CAP` shared with the mirror). The smoke test picks it up automatically from `BALANCE_PRESETS` and adds "the Chance deck rolls in the smoke run under both profiles". `test/balance-cli.test.ts` now lists four presets and pins the A/B seats.
- **Tests:** `test/content.test.ts` has two new tests (card shapes with amounts stripped; deck contents). `test/integration-round-trip.test.ts` has a Reckless Blow-shaped repository round trip (the branch is whatever the real rng gives; the test asserts only that branch's `DamageDealt`). In `test/replay.test.ts`, the coverage game gets a free fixture `coin` Roll card in each opening hand: seat 0 hits, seat 1 misses on seed 42.
