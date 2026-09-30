# 11: Move battle creation onto flat specs

**What to build:** A prefactor that makes the Classes change easy. Rules keeps only `createBattleFromSpecs`: the rules-level `createBattle(mode, …)` and `BattleFactory.modeSpecs` are removed. Rules no longer knows mode specs exist, so later tickets can reshape mode specs (class references, not stats) without touching rules.

Every caller moves to either flat `CombatantSpec`s (rules tests) or the session seam (`createBattleSession`). Behaviour doesn't change: the same seeds give the same battles, and the suite stays green.

See [Rules and session wiring for class stats](03-rules-session-wiring.md).

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] `createBattle(mode, …)` and `BattleFactory.modeSpecs` no longer exist in rules; `createBattleFromSpecs` is the only rules entry point for building a battle
- [ ] `createBattleSession(mode, …)` still works, and it's the only place that turns a mode into specs
- [ ] Rules, battle, enemy-policy, replay, coop and integration tests that used `createBattle(mode)` build from flat specs or through the session seam
- [ ] No behaviour change: existing expectations (hands, HP, events) are unchanged
- [ ] Typecheck and the full test suite pass
