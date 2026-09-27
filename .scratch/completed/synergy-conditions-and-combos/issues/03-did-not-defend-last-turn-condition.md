# 03: `didNotDefendLastTurn` condition and defend tracking

**What to build:** The game tracks whether each combatant defended on their previous turn, and Synergy cards can require that they did not. Any `defend` effect a combatant applies sets their `defended` flag; `shieldTeam` does not count. At the start of each combatant's own turn, `defended` moves into a new `defendedLastTurn` flag and then resets. This is one step in the turn-start lifecycle phase. The `didNotDefendLastTurn` condition holds when `defendedLastTurn` is false. This gives the Archer trade-off: defend this turn, and Sharpshot is locked out on the next one.

**Blocked by:** 02 (`selfHpBelow` staging condition)

**Status:** ready-for-agent

- [ ] `Combatant` gains `defendedLastTurn`; `defended` now means "defended during the current own turn", and both appear in the session view
- [ ] Applying a `defend` effect sets the source's `defended`; `shieldTeam` does not
- [ ] At the combatant's own turn start, `defended` moves into `defendedLastTurn` and resets to false, as a turn-start lifecycle step
- [ ] Content-catalog validation accepts `didNotDefendLastTurn` with no parameters and rejects extra or malformed fields, with an error naming the card
- [ ] Defending on one turn makes a `didNotDefendLastTurn` card report `condition_unmet` on the next turn; not defending leaves it stageable
- [ ] The lock lasts one turn only: two turns later, with no further defend, the card is stageable again
- [ ] The synergy summary describes the condition (e.g. "Requires: did not defend last turn")
- [ ] Replay tests pass, and existing event logs are unchanged apart from the new state fields
