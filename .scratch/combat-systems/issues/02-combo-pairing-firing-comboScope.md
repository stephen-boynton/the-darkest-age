# 02: Combo pairing, firing and comboScope

**What to build:** Two combatants can complete a combo: when a second player stages a same-colour synergy card while a pairable slot is held, the combo fires immediately — the held slot's synergy effect executes with the slot A owner as source and their first living enemy as target — both slots clear, and a ComboFired event is emitted. The RulesConfig comboScope gates pairing: 'team' (default) requires both owners to share a team; 'any' permits cross-team pairing. Unavailable synergy rows show the correct unavailableReason from getValidActions rather than failing validation after the fact.

**Blocked by:** 01 (synergy slot staging, replacement and expiry).

**Status:** claimed

- [x] Pairing a same-colour synergy card with a held slot fires the combo effect immediately
- [x] Combo effect source is the slot A (held slot) owner; target is their first living enemy
- [x] Both slots clear after firing and a ComboFired event is emitted
- [x] comboScope 'team' blocks cross-team pairing; 'any' allows it
- [x] Blocked pairing shows as a synergy-row unavailableReason from getValidActions
- [x] Combo plays remain deterministic and replayable (identical event logs)
- [x] Tests cover both scopes, colour mismatch, and source/target resolution in multi-combatant states

## Comments

- Implemented via `RulesConfig.comboScope` (default 'team') threaded through `resolve(..., config)` and `BattleSession(initial, cards, config)`; blocked pairings surface as the new `combo_blocked` RejectReason both in `getValidActions` and session validation. Scope-blocked plays consume nothing (hand, energy, piles untouched). Tests in `test/combo.test.ts` (12) following the existing hand-built fixture patterns; full suite 139/139 green.
- Post-review fixes: pairing while the pairing combatant already holds a slot now clears that slot with a SynergyExpired event before firing (spec: replacement semantics + "both slots clear"); colour-match slot scan deduplicated into one `colourMatchedSlot` predicate. 13 tests; full suite 140/140 green.
- **Status:** done
