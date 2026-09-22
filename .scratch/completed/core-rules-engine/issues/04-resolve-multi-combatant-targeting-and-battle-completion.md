# 04: Resolve multi-combatant targeting and battle completion

**What to build:** Effects can select valid living enemies or allies in team-based battles, combatants can die, and battles end correctly when fewer than two teams remain.

**Blocked by:** 03: Resolve the core turn and card flow

**Status:** ready-for-agent

- [x] Omitted targets select the first living enemy according to the rules.
- [x] Explicit targets accept living valid enemies and reject dead or allied combatants.
- [x] Ally effects select the correct living allies, including the source where specified.
- [x] A combatant transitions to dead only once and no longer participates in turn order or targeting.
- [x] Battle completion detects surviving teams and emits `BattleEnded` with the correct winner team.
- [x] Simultaneous team elimination produces the specified no-winner result.
