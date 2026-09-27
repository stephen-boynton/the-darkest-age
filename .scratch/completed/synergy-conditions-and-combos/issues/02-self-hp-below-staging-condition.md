# 02: `selfHpBelow` staging condition

**What to build:** A Synergy card can declare staging conditions, and the first kind, `selfHpBelow { threshold }`, is enforced everywhere. A card whose condition isn't met shows as greyed out on the battle screen with the reason `condition_unmet`. The server rejects a play without spending energy or moving the card, and the enemy AI skips the card. All listed conditions must hold, and an absent or empty list means no condition. The threshold is a fraction of max HP in (0, 1], and the condition holds when `hp < threshold × maxHp`, read at play time. When an ally pairs with a held slot, the pairing card's own conditions are enforced too.

**Blocked by:** 01 (Single play gate)

**Status:** ready-for-agent

- [ ] The canonical Synergy block accepts an optional `conditions` list; the rules `SynergyDefinition` gains `conditions?`
- [ ] Content-catalog validation rejects an unknown condition type, and a `selfHpBelow` threshold that is missing, non-numeric, ≤ 0 or > 1, with an error naming the card
- [ ] `RejectReason` gains `condition_unmet`; the play gate checks it on the synergy row only, after `insufficient_resource` and before `combo_blocked`
- [ ] Valid actions mark the synergy row unavailable with `condition_unmet` when HP is at or above the threshold, and available just below it
- [ ] The session rejects a condition-unmet stage with `condition_unmet`, spending no energy and leaving the hand unchanged
- [ ] Taking damage mid-battle that drops HP below the threshold makes the card stageable on the next check
- [ ] The pairing player's condition is enforced: an ally who doesn't meet their card's condition cannot pair with a held slot
- [ ] The enemy policy never picks a Synergy card whose condition it doesn't meet
- [ ] The battle view's disabled reason shows `condition_unmet`, and the synergy summary includes the condition text (e.g. "Requires: below 50% HP")
- [ ] The whole mechanic stays deterministic: the replay tests pass
