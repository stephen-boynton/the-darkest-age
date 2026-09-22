# 05: Apply status effects and defensive modifiers

**What to build:** Combat effects behave according to the specification, including poison, block, strength, frail, healing, and team shielding.

**Blocked by:** 03: Resolve the core turn and card flow

**Status:** ready-for-agent

- [ ] Poison ticks with the specified magnitude and duration, then expires correctly.
- [ ] Block absorbs damage before HP and emits the correct dealt and blocked amounts.
- [ ] Strength modifies attack values and frail modifies defend values, with results floored at zero.
- [ ] Healing respects maximum HP and team shielding grants block to the correct allies.
- [ ] Status amounts are clamped at ±99 and durations follow the specified lifecycle.
