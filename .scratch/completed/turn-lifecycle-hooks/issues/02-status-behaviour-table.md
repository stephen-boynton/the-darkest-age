# 02: Status behaviour table

**What to build:** A single behaviour table maps each status kind to optional hooks:

- `onTurnStart`
- `onTurnEnd`
- `modifyOutgoingDamage`
- `modifyBlockGain`

The table covers the current statuses:

- **Poison**: on turn start, loses HP equal to its amount, bypassing block. It emits DamageDealt sourced from and targeting the owner, and can kill.
- **Strength**: adds its amount to outgoing damage.
- **Frail**: subtracts its amount from block gained.

Status ticking runs the turn hooks through the table, in the turn-start and turn-end phases from issue 01. Damage and block effects apply the modifiers through the table, clamped at zero. No code outside the table names individual status kinds.

Remove the unused `activated` flag from status state and from the session view.

**Blocked by:** 01 (ordered turn lifecycle phases).

**Status:** ready-for-agent

- [x] Poison, strength and frail are defined only in the behaviour table; the status tick and effect resolution no longer special-case them
- [x] Poison ticks at its owner's turn start for its full duration, bypasses block, can kill, and then expires (existing status-effects tests pass)
- [x] Poison applied this turn never ticks on the turn it was applied; a test pins this without the `activated` flag
- [x] Strength and frail modify damage and block exactly as before, clamped at zero
- [x] `onTurnEnd` hooks run for the outgoing combatant only, shown with a stub table injected into the hook-running step
- [x] Status state is `{ amount, duration }`; `activated` is gone from the rules types, the session view and test fixtures
- [x] Status behaviour lives in code, never in battle state, so state stays structured-cloneable
- [x] Replay tests stay green

## Comments

- The table is `STATUS_BEHAVIOURS` in `src/rules/statuses.ts`. `resolve` takes it as an optional last argument (default: the shipped table) and passes it to the hook step (`runStatusHooks`, where it is required) and the modifiers, so a stub table reaches both. `die`/`checkBattleCompletion` moved to `src/rules/defeat.ts` to avoid an import cycle; `checkBattleCompletion` is still exported from the rules index.
- Poison timing without `activated` is pinned by two tests: poison applied on another combatant's turn, and poison landing on the active combatant mid-turn through a cross-team combo (`comboScope: 'any'`). Mutation-checked: a poison that also ticks at turn end fails both.
- Known limitation (per the ticket's order): fizzle and the completion check run once, after all phases. A future `onTurnEnd` hook that kills the last member of a team would still see TurnStarted and the incoming turn start run before BattleEnded.
- Fixtures: `activated` was removed from status fixtures in the status-effects, turn-flow, targeting, combo, combo-fizzle, authoritative-session and battle-view-model tests. The test "a newly applied, unactivated strength…" was renamed to drop "unactivated". SPEC.md's open-question answers no longer mention `activated`.
