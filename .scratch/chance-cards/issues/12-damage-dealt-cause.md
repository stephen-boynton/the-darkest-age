# 12: `DamageDealt.cause` (prefactor)

**What to build:** Every `DamageDealt` event says why the HP went: card damage carries `cause: 'damage'` and poison ticks carry `cause: 'poison'`. The Balance run's poison tally keys off `cause` instead of inferring poison from `sourceIndex === targetIndex`. This makes room for HP loss (ticket 13), which is also self-inflicted but isn't poison. Nothing a player or a Balance run sees changes.

Spec: [Chance cards](../spec.md), Rules resolution → `DamageDealt.cause`; Balance run → Cause split.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] `DamageDealt` has a required `cause: 'damage' | 'poison' | 'hpLoss'` (the `hpLoss` member exists for ticket 13, but nothing emits it yet)
- [ ] Card damage emits `cause: 'damage'`, and poison ticks emit `cause: 'poison'`
- [ ] The Balance run's metric fold switches on `cause` for poison taken, damage dealt and block absorbed, and no longer uses the source-equals-target test
- [ ] Every existing test fixture that builds a `DamageDealt` carries `cause`
- [ ] A rules test asserts `cause` for card damage and for a poison tick
- [ ] Balance output for existing presets is unchanged
- [ ] `verify` passes
