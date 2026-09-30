# 12: `DamageDealt.cause` (prefactor)

**What to build:** Every `DamageDealt` event says why the HP went: card damage carries `cause: 'damage'` and poison ticks carry `cause: 'poison'`. The Balance run's poison tally keys off `cause` instead of inferring poison from `sourceIndex === targetIndex`. This makes room for HP loss (ticket 13), which is also self-inflicted but isn't poison. Nothing a player or a Balance run sees changes.

Spec: [Chance cards](../spec.md), Rules resolution → `DamageDealt.cause`; Balance run → Cause split.

**Blocked by:** None (can start immediately).

**Status:** resolved

- [x] `DamageDealt` has a required `cause: 'damage' | 'poison' | 'hpLoss'` (the `hpLoss` member exists for ticket 13, but nothing emits it yet)
- [x] Card damage emits `cause: 'damage'`, and poison ticks emit `cause: 'poison'`
- [x] The Balance run's metric fold switches on `cause` for poison taken, damage dealt and block absorbed, and no longer uses the source-equals-target test
- [x] Every existing test fixture that builds a `DamageDealt` carries `cause`
- [x] A rules test asserts `cause` for card damage and for a poison tick
- [x] Balance output for existing presets is unchanged
- [x] `verify` passes

## Comments

- New exported type `DamageCause = 'damage' | 'poison' | 'hpLoss'` in `src/rules/types.ts`; `DamageDealt.cause: DamageCause` is required.
- `dealDamage` (`src/rules/resolve.ts`) emits `cause: 'damage'`; the poison tick (`src/rules/statuses.ts`) emits `cause: 'poison'`.
- `foldMetrics` (`src/sim/balance.ts`) switches on `event.cause`; the `hpLoss` case is a no-op placeholder for ticket 13 to add `ClassTotals.hpLoss`.
- Rules assertions live in `test/status-effects.test.ts` (poison tick → `poison`, enemy attack into block → `damage`).
- Balance output for all three presets (40 seeds) was diffed old vs new fold: byte-identical.
- `test/event-batch-animator.test.ts` uses loose untyped `{ type: 'DamageDealt' }` records (not `BattleEvent`), so it was left alone; the malformed-event fixture in `test/battle-view-model.test.ts` was also left as is. The test-only `curse` status in `test/turn-flow.test.ts` uses `cause: 'poison'` (a status tick).
