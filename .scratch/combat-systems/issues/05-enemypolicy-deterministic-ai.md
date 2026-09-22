# 05: EnemyPolicy deterministic AI

**What to build:** An AI-controlled combatant takes its turns unaided. A pure chooseEnemyIntent function in Rules inspects the battle state and returns exactly one intent per call, in this fixed pass order: close an existing pairable combo, stage a synergy slot if possible, play an affordable action card with a valid target, end turn. It uses getValidActions and the shared livingEnemies/livingAllies targeting helpers so AI and human validation share one code path. The Session layer feeds the returned intent back through submitIntent on AI turns. Same seed and state produce identical AI intent sequences, preserving replay integrity.

**Blocked by:** 02 (combo pairing, firing and comboScope).

**Status:** ready-for-agent

- [ ] AI intent pass order is exactly: close combo, open slot, action card, end turn
- [ ] AI targeting uses livingEnemies/livingAllies helpers shared with human validation
- [ ] chooseEnemyIntent is a pure function of state (no randomness, no time)
- [ ] Session layer plays AI turns by feeding chosen intents through submitIntent
- [ ] A full AI vs player battle completes without human input for the AI side
- [ ] Running the same seeded battle twice yields identical event logs
- [ ] Each returned intent passes validation (no IntentRejected for AI plays)
