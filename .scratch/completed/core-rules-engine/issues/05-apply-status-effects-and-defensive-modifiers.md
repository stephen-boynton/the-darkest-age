# 05: Apply status effects and defensive modifiers

**What to build:** Combat effects behave according to the specification, including poison, block, strength, frail, healing, and team shielding.

**Blocked by:** 03: Resolve the core turn and card flow

**Status:** resolved

- [x] Poison ticks with the specified magnitude and duration, then expires correctly.
- [x] Block absorbs damage before HP and emits the correct dealt and blocked amounts.
- [x] Strength modifies attack values and frail modifies defend values, with results floored at zero.
- [x] Healing respects maximum HP and team shielding grants block to the correct allies.
- [x] Status amounts are clamped at ±99 and durations follow the specified lifecycle.

## Answer

Implemented in `src/rules/resolve.ts` (with `activated` added to the status shape in `src/rules/types.ts`); tests in `test/status-effects.test.ts` (TDD, red-green).

Decisions (documented in code, following SPEC's open-question provisional answers):

- Statuses now carry `activated`; tick happens when the owner's `TURN_START` resolves (after `TurnStarted`): poison ticks once per owner turn start, bypassing block (verified by test), then every status duration decrements and exhausted statuses are removed. Poison applied on turn T ticks exactly N times (victim's next N turn starts). A poison tick can kill and end the battle.
- All damage routes through a `dealDamage` helper: block absorbs first, `DamageDealt` carries hp loss as `amount` and absorbed as `blocked` (6 into 5 block → amount 1, blocked 5).
- Strength adds to attack damage; frail subtracts from defend; both floor at zero. Newly applied, unactivated strength/frail still modify cards played the same turn (summed regardless of activation).
- Healing stays capped at maxHp. `shieldTeam` grants block to living allies other than the source.
- Stacking clamps totals at ±99 and keeps the max duration; stacking does not reset activation.
- Review fixes: poison tick no longer routes through `dealDamage` (it hits HP directly with `blocked: 0`); `shieldTeam` reuses `livingAllies`; status kinds typed as a union; stray doc comment removed.

Existing tests in `targeting.test.ts` / `turn-flow.test.ts` updated for the `activated` field.
