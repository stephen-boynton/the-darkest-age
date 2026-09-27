# 04: Staging target and fallback on expiry

**What to build:** A player picks a target when staging a Synergy card. If no partner pairs before the slot expires, the card fires its fallback, meaning its non-synergy powers. The fallback comes from the owner and lands on the chosen target, or on the first living enemy if that target has died. Either way, the card stays exhausted. A card with no fallback simply expires. A slot that is replaced by a new stage or that fizzles emits its existing event and does not fire a fallback. A card is Action or Synergy, never both.

**Blocked by:** 01 (Single play gate)

**Status:** ready-for-agent

- [ ] The canonical Synergy block accepts an optional `fallback` effect list; the rules `SynergyDefinition` gains `fallback?`
- [ ] Content-catalog validation rejects a malformed fallback effect, and a card with both `action` and `synergy`, each with an error naming the card
- [ ] `SynergySlot` gains an optional `targetIndex`; staging stores the intent's `targetIndex` when it names a living enemy
- [ ] The synergy row's valid targets are the living enemies whenever the card's fallback or combo effect targets enemies
- [ ] When a slot expires by time, SynergyExpired is emitted and then, if the owner is alive, the fallback resolves from the owner at the stored target
- [ ] If the stored target is dead or absent (e.g. the enemy AI staged without a target), the fallback hits the first living enemy
- [ ] No fallback fires when the card has none, when the slot is replaced by a new stage, or when it fizzles
- [ ] Fallback damage shows up as normal DamageDealt events, and killing the last enemy completes the battle in the same resolve
- [ ] The synergy summary reads condition → fallback
- [ ] Replay tests pass
