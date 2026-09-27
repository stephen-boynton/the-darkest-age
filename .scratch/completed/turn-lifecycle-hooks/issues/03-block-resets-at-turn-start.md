# 03: Block resets at turn start

**What to build:** Add a turn-start step that resets the incoming combatant's block to zero. It runs after the energy refill and before status hooks.

Block gained on your own turn, or given by an ally's team shield, therefore lasts through every other combatant's turn until yours starts again. No new event is emitted; the client sees the change in the state it receives.

**Blocked by:** 01 (ordered turn lifecycle phases).

**Status:** ready-for-agent

- [x] Block clears to zero at the start of its owner's turn
- [x] Block is untouched at the start of any other combatant's turn
- [x] Block from an ally's team shield lasts until the recipient's next turn start
- [x] Poison still bypasses block and is unaffected by the reset
- [x] A combatant's block still absorbs damage during the enemies' turns before being cleared
- [x] Existing tests that relied on block persisting across the owner's turn start are updated, and each change is noted in the comments below

## Comments

- Changed expectation: `test/status-effects.test.ts` "a poison tick bypasses block" asserted the victim's block stayed at 10 after their turn start. The victim's own turn-start reset now clears it before poison ticks, so the test asserts `block === 0` plus a `DamageDealt` of amount 3, blocked 0 (HP still 20 → 17). No other existing test relied on block persisting.
- Because the reset runs before status hooks, poison's block bypass is no longer observable through normal play. A new test, "a poison tick bypasses block its owner holds at the time", injects a stub status that grants block before poison ticks and asserts the block is untouched. Mutation-checked: a poison that respects block fails it.
- Differential fuzz with only the incoming combatant's block normalised: events identical and state otherwise identical across ~234k resolves.
