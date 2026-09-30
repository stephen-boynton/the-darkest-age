# 02: Self-harm effect for backfires

Type: grilling
Status: resolved
Blocked by:

## Question

What is the new effect that harms its own source, used for backfire failure branches?

- Name in content and in the card editor (e.g. `selfDamage` / `self_damage`, "Backlash"?).
- Does it go through block the way `damage` does, or bypass it the way poison ticks do? Do the source's `strength`/`frail` statuses scale it?
- Can it kill its source, and what does a self-inflicted defeat mean for a battle's outcome (e.g. the last living member of a team)?
- Is it allowed anywhere (as an unconditional cost on a normal card), or only inside a Roll branch?
- Should other self-targeted outcomes (e.g. applying `frail` or `poison` to self) be covered by the same effect, or stay out?

## Comments

**From Roll effect schema and resolution (01).** Once only one team is left alive, a card's remaining effects stop resolving, so a backfire after the killing blow can't turn a win into a mutual wipe. Whether self-harm can kill its source in other situations is still this ticket's question. Self-harm never contributes to a card's aim.

## Answer

Resolved by grilling on 2026-09-28.

**Name and shape.** `{ kind: 'loseHp', amount }`. The card editor calls it "Lose HP", and the domain term is **HP loss** (CONTEXT.md is updated). It isn't called damage, because it doesn't behave like damage.

**Scope.** HP only. There's no general "to self" family: `frail` and `strength` already land on their source, so a "you become frail" backfire works with today's effects. Self-poison waits for a card that needs it.

**Resolution.** The source loses `amount` HP directly. It skips block (like a poison tick) and isn't scaled by `strength`, `frail` or any status modifier, so the card face states the exact cost.

**Lethal.** It can kill its source. Two stop rules apply:
- Battle decided (ticket 01): once one team or none is left alive, the card's remaining effects stop.
- Player dead, battle continues (e.g. a co-op ally still lives): the card's remaining effects stop, generalised to "a card stops resolving once its player is dead". The phase goes to `TURN_END`, so the next automatic step passes the turn to the next living combatant, as it does for a death at turn start. Existing handling of the dead stands: their hand isn't discarded (`discardHand` skips the dead), and their staged slot fizzles through `fizzleBrokenCombos`.

**Where it may appear.** Only among `action` effects, either as an unconditional cost ("lose 2 HP: draw 3") or inside a Roll branch. It never aims a card (ticket 01).

**Event.** `DamageDealt` gains a required `cause: 'damage' | 'poison' | 'hpLoss'`. HP loss emits `DamageDealt { sourceIndex = targetIndex = source, amount, blocked: 0, cause: 'hpLoss' }`, and poison ticks emit `cause: 'poison'`. The Balance run stops treating `sourceIndex === targetIndex` as poison (`src/sim/balance.ts:307`) and keys off `cause`. That check would otherwise count backfires as poison taken. The client works unchanged.

**Validation (`validateContent`).** `amount` must be an integer ≥ 1, with no `duration`. `loseHp` in a synergy combo effect or fallback is rejected with an actionable error.

**Planner.** Scoring needs no change: `scoreEndOfTurn` already counts the actor's own HP, `alliesLost` and the battle outcome, so a self-hit and a self-kill score correctly.
