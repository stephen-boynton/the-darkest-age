# 03: Combo fizzle and slot cleanup

**What to build:** When a staged combo's pairing condition stops holding before pairing — an owner dies, or the pairing becomes scope-blocked — SynergyFizzled is emitted for both affected slots and the slots are cleaned up, so battle state never carries dead slots and players see why their combo failed.

**Blocked by:** 02 (combo pairing, firing and comboScope).

**Status:** ready-for-agent

- [ ] A pairing condition turning false before pairing emits SynergyFizzled for both slots
- [ ] Both affected slots are cleaned up (nulled) after fizzle
- [ ] Owner death triggers fizzle for any staged combos they participate in
- [ ] Fizzle events are deterministic and appear in the replay log
- [ ] Tests cover fizzle by death and fizzle by scope/blocking, on top of valid non-fizzle pairing
