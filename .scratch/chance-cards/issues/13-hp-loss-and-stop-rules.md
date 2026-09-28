# 13: HP loss effect and card stop rules

**What to build:** A card may carry **HP loss** (`{ kind: 'loseHp', amount }`) in its `action` list. Playing it makes the card's own player lose exactly `amount` HP. HP loss skips block, ignores `strength`, `frail` and every other status, and can kill its source. Two stop rules now apply to every card:
- **Battle decided:** once one team or none is left alive, the card's remaining effects stop.
- **Player dead:** once the card's own player is dead, the card's remaining effects stop and the phase goes to `TURN_END`, so the turn passes to the next living combatant.

The player sees "Lose N HP" on the card, a "-N" float on their own panel and "<name> loses N HP" in the battle log. A Balance run reports HP loss taken apart from poison and damage.

Spec: [Chance cards](../spec.md), Content and validation, Rules resolution (HP loss resolution, Stop rules), Balance run (Cause split, Markdown), Battle client (card face wording, Battle log). Decision: [Self-harm effect for backfires](02-self-harm-effect.md).

**Blocked by:** 12 (`DamageDealt.cause`).

**Status:** ready-for-agent

- [ ] `loseHp` is an `Effect` kind with an integer `amount` ≥ 1 and no `duration`
- [ ] HP loss emits `DamageDealt { sourceIndex = targetIndex = source, amount, blocked: 0, cause: 'hpLoss' }`, and HP drops by exactly `amount` whatever the block or statuses
- [ ] HP loss can kill its source, and it never contributes aim to `aimOf`
- [ ] `validateContent` rejects `loseHp` in a synergy combo effect or fallback with an actionable error, and rejects a non-integer or < 1 `amount` or any `duration`
- [ ] Battle-decided rule: a fixture card whose first effect ends the battle fires none of its later effects, and a win already earned stands even if a later self-harm would have killed the player
- [ ] Player-dead rule: a fixture card that kills its own player stops its remaining effects and goes to `TURN_END`, and the next automatic step passes the turn to the next living combatant while their team fights on
- [ ] The dead player's hand and staged slot are handled as today (`discardHand` skips them and the slot fizzles)
- [ ] No shipped card's behaviour changes
- [ ] Balance: `ClassTotals.hpLoss` counts `cause: 'hpLoss'` (never as damage dealt or poison), is reported as `hpLossPerRound`, and the class table gains "HP loss taken / round" only when some class took HP loss
- [ ] Client: `describeEffects` reads `loseHp` as "Lose N HP", the battle log reads "<name> loses N HP" (the view model supplies names to `describeEvent`), and the loss floats "-N" on the roller's own panel
- [ ] `verify` passes
