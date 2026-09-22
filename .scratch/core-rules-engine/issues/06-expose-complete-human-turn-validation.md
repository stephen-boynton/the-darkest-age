# 06: Expose complete human-turn validation

**What to build:** `getValidActions` and intent validation accurately describe what the active human combatant may do, including row availability, energy, targets, and current battle state.

**Blocked by:** 04: Resolve multi-combatant targeting and battle completion; 05: Apply status effects and defensive modifiers

**Status:** ready-for-agent

- [ ] Every defined rejection reason is returned for its governing condition.
- [ ] `getValidActions` reports available rows, unavailable-row reasons, and valid target indices for every card in hand.
- [ ] Validation accounts for current energy, card rows, living targets, team membership, phase, turn ownership, and battle completion.
- [ ] Invalid validation attempts never mutate state or append to the intent log.
- [ ] Non-human, inactive, dead, and non-`MAIN` combatants receive no usable actions.
