# 03: Combo fizzle and slot cleanup

**What to build:** When a staged combo's pairing condition stops holding before pairing — an owner dies, or the pairing becomes scope-blocked — SynergyFizzled is emitted for both affected slots and the slots are cleaned up, so battle state never carries dead slots and players see why their combo failed.

**Blocked by:** 02 (combo pairing, firing and comboScope).

**Status:** ready-for-agent

- [x] A pairing condition turning false before pairing emits SynergyFizzled for both slots
- [x] Both affected slots are cleaned up (nulled) after fizzle
- [x] Owner death triggers fizzle for any staged combos they participate in
- [x] Fizzle events are deterministic and appear in the replay log
- [x] Tests cover fizzle by death and fizzle by scope/blocking, on top of valid non-fizzle pairing

## Comments

- Implemented `fizzleBrokenCombos` in `src/rules/resolve.ts`: after every state-changing resolve (intent plays, automatic turn advances) and at the top of MAIN-phase intent handling, each staged slot whose owner is dead, or which is colour-matched with another held slot but has no pairable one under the current `comboScope`, emits `SynergyFizzled` and is nulled. Slots are evaluated simultaneously against the incoming slots, so a mutually blocked pair fizzles both of its slots ("both affected slots") while a slot that still has a valid partner survives; a slot with no colour match at all (freshly staged, waiting) is never fizzled for blocking. Each resolve therefore restores the invariant that every held slot is pairable-or-unmatched.
- Death of a slot owner inside a resolve (attack damage, poison tick at turn start) fizzles that owner's slot plus the slots of the staged combos it participated in, in the same resolve. The issue 01 dead-combatant turn-wrap test was updated: a dead owner's slot now fizzles at the next resolve instead of surviving to its expiry boundary (turn-number arithmetic assertions kept, expiry asserted never to fire for a dead owner's slot).
- Tests in `test/combo-fizzle.test.ts` (9): fizzle by attack death (both slots), unmatched dead slot alone, poison death within the same advance, mutual scope-blocked pair (both fizzle), blocked slot alone when a same-team partner remains for the others, valid pending pair still fires, no-match slots never blocked-fizzled, session integration, and replay determinism. Full suite 149/149 green.

**Status:** done
