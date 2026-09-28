# 13: HP loss effect and card stop rules

**What to build:** A card may carry **HP loss** (`{ kind: 'loseHp', amount }`) in its `action` list. Playing it makes the card's own player lose exactly `amount` HP. HP loss skips block, ignores `strength`, `frail` and every other status, and can kill its source. Two stop rules now apply to every card:
- **Battle decided:** once one team or none is left alive, the card's remaining effects stop.
- **Player dead:** once the card's own player is dead, the card's remaining effects stop and the phase goes to `TURN_END`, so the turn passes to the next living combatant.

The player sees "Lose N HP" on the card, a "-N" float on their own panel and "<name> loses N HP" in the battle log. A Balance run reports HP loss taken apart from poison and damage.

Spec: [Chance cards](../spec.md), Content and validation, Rules resolution (HP loss resolution, Stop rules), Balance run (Cause split, Markdown), Battle client (card face wording, Battle log). Decision: [Self-harm effect for backfires](02-self-harm-effect.md).

**Blocked by:** 12 (`DamageDealt.cause`).

**Status:** resolved

- [x] `loseHp` is an `Effect` kind with an integer `amount` ≥ 1 and no `duration`
- [x] HP loss emits `DamageDealt { sourceIndex = targetIndex = source, amount, blocked: 0, cause: 'hpLoss' }`, and HP drops by exactly `amount` whatever the block or statuses
- [x] HP loss can kill its source, and it never contributes aim to `aimOf`
- [x] `validateContent` rejects `loseHp` in a synergy combo effect or fallback with an actionable error, and rejects a non-integer or < 1 `amount` or any `duration`
- [x] Battle-decided rule: a fixture card whose first effect ends the battle fires none of its later effects, and a win already earned stands even if a later self-harm would have killed the player
- [x] Player-dead rule: a fixture card that kills its own player stops its remaining effects and goes to `TURN_END`, and the next automatic step passes the turn to the next living combatant while their team fights on
- [x] The dead player's hand and staged slot are handled as today (`discardHand` skips them and the slot fizzles)
- [x] No shipped card's behaviour changes
- [x] Balance: `ClassTotals.hpLoss` counts `cause: 'hpLoss'` (never as damage dealt or poison), is reported as `hpLossPerRound`, and the class table gains "HP loss taken / round" only when some class took HP loss
- [x] Client: `describeEffects` reads `loseHp` as "Lose N HP", the battle log reads "<name> loses N HP" (the view model supplies names to `describeEvent`), and the loss floats "-N" on the roller's own panel
- [x] `verify` passes

## Comments

- `Effect` gains `{ kind: 'loseHp'; amount }` (`src/rules/types.ts`). `resolve.ts` has a private `loseHp()` that emits `DamageDealt { sourceIndex = targetIndex = source, amount, blocked: 0, cause: 'hpLoss' }`. `amount` is the full amount, not clamped to remaining HP (like card damage, unlike a poison tick); `die` clamps `hp` to 0.
- Stop rules live in `applyEffects` (`src/rules/resolve.ts`), which now calls a per-effect `applyEffect` and returns after any effect that leaves the battle decided or the actor dead. The check runs *after* each effect, never before the first one, so a combo's pairing effect or a second expiring fallback (different cards) still fire as before. Ticket 14's Roll can reuse this: a Roll branch resolved through `applyEffects` gets the stop rules for free, but the card's own remaining effects after the Roll need the check too, so resolve the branch inline in the same loop (or re-check after it).
- New `battleDecided(state)` in `src/rules/defeat.ts` (one team or none alive); `checkBattleCompletion` uses it.
- Player dead: at the end of `resolve`'s play path, `if (!actor.alive && phase === 'MAIN') phase = 'TURN_END'`. The planner already stops expanding a child whose phase isn't MAIN.
- `validateContent` (`src/content/catalog.ts`): `validateEffect` now takes a placement (`'action' | 'effect' | 'fallback'`); `loseHp` outside `action` throws "Card X has loseHp in its synergy effect|fallback; HP loss may appear only in an action list". Amount < 1 / non-integer / any `duration` key rejected.
- Balance: `ClassTotals.hpLoss` and `perClass[...].hpLossPerRound`. The JSON report for existing presets gains `hpLoss: 0` / `hpLossPerRound: 0`; the Markdown is unchanged unless some class took HP loss (`classTable` in `src/sim/summary.ts`).
- Client: `describeEffects` reads "Lose N HP" (capitalised per spec; other effects are still lower case — ticket 20 may want to unify casing). `computeVisualEffects(played, panels, names = [])` gains a `names` argument (combatant names by seat index), passed by `battle-screen.ts` from `current.view.combatants`; `describeEvent(event, names)` reads HP loss as "<name> loses N HP" (falls back to "Combatant i"). Ticket 20 can use `names` for the `DieRolled` log line. The "-N" float on the roller's own panel came for free from `targetIndex`.
- Tests: `test/hp-loss.test.ts` (HP loss, aim, both stop rules), `test/content.test.ts`, `test/balance.test.ts` (cause split, Markdown column), `test/battle-view-model.test.ts`.
