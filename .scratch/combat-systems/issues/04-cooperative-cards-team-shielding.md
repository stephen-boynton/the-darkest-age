# 04: Cooperative cards and team shielding (coop_skirmish)

**What to build:** The coop game mode becomes combo-viable: Ember and Mend are added as synergy cards to a new coop_skirmish deck (2× Attack, Defend, Mend, 2× Ember, Fire Strike), so allies can Ember-combo for damage and Mend-combo for healing. The shieldTeam effect grants block to every living ally other than the source, emitting one BlockGained event per ally with the correct targetId. A full co-op battle demonstrates both: allies pairing Ember/Mend and shielding the team.

**Blocked by:** 02 (combo pairing, firing and comboScope).

**Status:** done

- [x] Ember is a synergy card that combos for damage
- [x] Mend is a synergy card that combos for healing
- [x] coop_skirmish deck defined with the listed card contents
- [x] shieldTeam grants block to livingAllies(other than source) with one BlockGained event per ally, targetId correct
- [x] Combo effects use the slot A owner's stats as source
- [x] Content validation accepts the new cards and mode (existing content validators pass)
- [x] A seeded coop battle test shows Ember/Mend combos and team shielding end to end

## Comments

- Most mechanics were already in place from tickets 01–03: Ember/Mend synergy cards in `cards.json`, the `coop_skirmish` deck in `decks.json`, the `shieldTeam` effect in `applyEffects` (one `BlockGained` per living ally other than the source, correct `targetId`), and combo sourcing from the held slot's owner including their strength for damage (`fireCombo` → `applyEffects` with the slot A owner as actor). The shipped-content validator already accepts all of it via `loadContentCatalog`.

- Added `ward` (blue, action `shieldTeam` 4) to `cards.json` so team shielding is playable in a real-content battle; it is not referenced by any deck, so the coop_skirmish composition is unchanged.

- New `test/coop-battle.test.ts` (3 tests): content assertions for Ember/Mend/coop_skirmish, and a seeded `createBattle('coop', 7)` battle driven through the pure rules seam — warden stages Ember, pyre pairs it (ComboFired ownerIndex 0, 8 damage to wight), pyre stages Mend, pyre plays Ward (BlockGained warden 4), the AI wight attacks with 4 blocked / 2 hp loss, then warden pairs Mend to heal pyre 30→35; slots all clear, turn 2, plus a same-seed replay-identity test. Full suite 152/152 green.
