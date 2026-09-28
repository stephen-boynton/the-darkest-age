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

**Status:** ready-for-agent

- [ ] The catalog carries the three cards and the `warden_chance` deck
- [ ] `test/content.test.ts` pins ids and shapes (die, Hit number, branch effect kinds), never amounts. Art is covered by the existing authored-art test.
- [ ] Preset `chance-warden`: Warden (`deckId: warden_chance`) vs Warden (standard deck), under both profiles, with the shared seeds and turn cap (a clean A/B against `pvp-warden-mirror`)
- [ ] `chance-warden` joins the `verify` smoke run, and the balance smoke test asserts `rolls > 0`
- [ ] Acceptance: under the planner profile, the Chance deck's win rate against the standard Warden is 45–55%. If it falls outside, retune amounts (following the pricing rule) without reopening the spec. Rules-profile results are reported, not gated.
- [ ] Repository round trip: the editor stores save a Reckless Blow-shaped card and a deck, which load through `validateContent` and play once through `resolve()` on the real rng. The test asserts `CardPlayed` → `DieRolled` → the events of the branch `success` names, and none from the other branch.
- [ ] Replay: the coverage game reaches `DieRolled` with both a hit and a miss
- [ ] The `verify` script, the bundle-boundary scan and ADR 0004 are unchanged
- [ ] `verify` passes
