# 05: Both combo effects fire, and `damageAll`

**What to build:** When an ally pairs a colour-matched Synergy card with a held slot, both cards contribute to the combo. Both slots clear and ComboFired is emitted, naming both players and both cards. Then the held card's combo effect (its `synergy.effect`) resolves from its owner at the held slot's target. After that, the pairing card's combo effect resolves from the ally at the intent's target. Single-target effects fall back to the first living enemy. A new effect kind, `damageAll`, lets Sharpshot + Fireball damage every living enemy.

**Blocked by:** 04 (Staging target and fallback on expiry)

**Status:** ready-for-agent

- [ ] `Effect` gains `damageAll { amount }`: it snapshots the source's living enemies before the first hit, then damages each through block, adding the source's strength and applying the outgoing-damage status modifier, with one DamageDealt per enemy
- [ ] Content-catalog validation rejects a malformed `damageAll` (missing or non-positive amount), with an error naming the card
- [ ] `ComboFired` gains `pairedIndex` and `pairedCardId` and keeps its existing fields
- [ ] On pairing, the held card's combo effect resolves from its owner at the held slot's target, then the pairing card's resolves from the actor at the intent's target
- [ ] Each combo effect uses its own owner's stats: buffing the strength of either player changes only that card's damage
- [ ] A single-target combo effect whose target is dead or absent hits the first living enemy
- [ ] Combo damage that kills the last enemy completes the battle in the same resolve, and later effects don't run against an empty side
- [ ] The battle view describes `damageAll` (e.g. "Deal 8 to all enemies"), and the synergy summary reads condition → fallback → combo
- [ ] Replay tests pass
