# 04: Cooperative cards and team shielding (coop_skirmish)

**What to build:** The coop game mode becomes combo-viable: Ember and Mend are added as synergy cards to a new coop_skirmish deck (2× Attack, Defend, Mend, 2× Ember, Fire Strike), so allies can Ember-combo for damage and Mend-combo for healing. The shieldTeam effect grants block to every living ally other than the source, emitting one BlockGained event per ally with the correct targetId. A full co-op battle demonstrates both: allies pairing Ember/Mend and shielding the team.

**Blocked by:** 02 (combo pairing, firing and comboScope).

**Status:** ready-for-agent

- [ ] Ember is a synergy card that combos for damage
- [ ] Mend is a synergy card that combos for healing
- [ ] coop_skirmish deck defined with the listed card contents
- [ ] shieldTeam grants block to livingAllies(other than source) with one BlockGained event per ally, targetId correct
- [ ] Combo effects use the slot A owner's stats as source
- [ ] Content validation accepts the new cards and mode (existing content validators pass)
- [ ] A seeded coop battle test shows Ember/Mend combos and team shielding end to end
