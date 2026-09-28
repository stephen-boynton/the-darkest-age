# 08: Balance metrics

**What to build:** The balance report gains the metrics a designer needs to compare classes, find dead cards, answer the SPEC's synergy question, and tell a bad energy curve from a weak AI.

Per matchup:
- **`perClass`:** damage dealt, damage absorbed by block, and poison damage, each per round.
- **`perCard`:** play rate by row (`action`, `synergy`), mean turn played, and played-win rate. Played-win rate is correlational only.
- **`synergy`:** staged, combos fired, expired, fallbacks fired and fizzled. The matchup's `comboScope` is carried alongside.
- **`waste`:** energy left unspent at turn end, and cards discarded unplayed, per turn.

Metrics are folded only from the `BattleEvent` stream and final states. Every metric keeps the raw counts and sums, so merging reports over disjoint seed ranges stays exact.

**Blocked by:** 02 (Balance run tracer: win rates)

**Status:** resolved

- [x] The report carries `perClass`, `perCard`, `synergy` and `waste` per matchup
- [x] Metrics come only from events and final states
- [x] Merge invariance still holds with the new metrics
- [x] Synergy counters are non-zero on a matchup built so combos fire
- [x] Two decks that differ by one card can be compared on the same seeds (a deck-swap comparison, the causal check for a card)
