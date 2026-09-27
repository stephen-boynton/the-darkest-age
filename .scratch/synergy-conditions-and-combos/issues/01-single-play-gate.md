# 01: Single play gate

**What to build:** One exported rules function decides whether a card can be played in a row. It takes the state, actor, card, row and combo scope, and returns the first failing reason in this order: `row_unavailable`, `insufficient_resource`, `combo_blocked`. The rules engine's play resolution, per-card valid actions and the session's intent validation all call it, replacing their three duplicated checks. The enemy policy inherits it through valid actions. This is a pure prefactor, so every existing battle behaves exactly as before.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] One exported rules function returns the play-rejection reason (or none) for an actor, card, row and combo scope
- [ ] Checks run in the order `row_unavailable` → `insufficient_resource` → `combo_blocked`, leaving room for `condition_unmet` between the last two
- [ ] Play resolution, valid actions and session intent validation all call it; none of them composes these checks inline any more
- [ ] Rejection reasons and event logs are unchanged for every existing scenario: the combo, combo-fizzle, synergy-slots, valid-actions, enemy-policy, turn-flow and replay tests pass unchanged
- [ ] A test through valid actions and one through session rejection show that both surfaces report the same reason for the same state
