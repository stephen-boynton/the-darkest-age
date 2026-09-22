# 02: Combo pairing, firing and comboScope

**What to build:** Two combatants can complete a combo: when a second player stages a same-colour synergy card while a pairable slot is held, the combo fires immediately — the held slot's synergy effect executes with the slot A owner as source and their first living enemy as target — both slots clear, and a ComboFired event is emitted. The RulesConfig comboScope gates pairing: 'team' (default) requires both owners to share a team; 'any' permits cross-team pairing. Unavailable synergy rows show the correct unavailableReason from getValidActions rather than failing validation after the fact.

**Blocked by:** 01 (synergy slot staging, replacement and expiry).

**Status:** ready-for-agent

- [ ] Pairing a same-colour synergy card with a held slot fires the combo effect immediately
- [ ] Combo effect source is the slot A (held slot) owner; target is their first living enemy
- [ ] Both slots clear after firing and a ComboFired event is emitted
- [ ] comboScope 'team' blocks cross-team pairing; 'any' allows it
- [ ] Blocked pairing shows as a synergy-row unavailableReason from getValidActions
- [ ] Combo plays remain deterministic and replayable (identical event logs)
- [ ] Tests cover both scopes, colour mismatch, and source/target resolution in multi-combatant states
