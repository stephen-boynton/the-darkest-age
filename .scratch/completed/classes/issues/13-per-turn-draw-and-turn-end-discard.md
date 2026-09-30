# 13: Per-turn draw and turn-end discard

**What to build:** The new turn rhythm. Each combatant draws its class's hand draw at the start of each of its own turns and discards its unplayed hand at the end, so every turn starts fresh from the draw. See [Rules and session wiring for class stats](03-rules-session-wiring.md) and [Turn-end discard event](09-turn-end-discard-event.md).

- **Opening:** there's no separate opening hand. At battle creation only combatant 0 is dealt its `handDraw`, as its turn-1 draw. Everyone else starts with an empty hand. `HAND_SIZE` and `dealEmptyHand` are removed.
- **Turn start:** the last `TURN_START` step draws `handDraw` cards unconditionally, through the existing draw with its reshuffle.
- **Turn end:** a new `TURN_END` step, after the status hooks, moves the whole unplayed hand to discard, including cards drawn mid-turn. It emits a new public `BattleEvent`, `HandDiscarded { combatantIndex: number; cardIds: string[] }`, with no `count`.
  - It emits nothing when the hand is empty.
  - It skips the discard entirely when the actor died to a turn-end status or the battle has ended.
  - Batch order: status-hook events → `HandDiscarded` → the next `TurnStarted` → `CardsDrawn`.
- **Visibility:** `HandDiscarded` is not redacted, since the discard pile is already public. `redactEventsForViewer` stays scoped to `CardsDrawn`.
- **Client:** the event log shows "HandDiscarded (N)", where N is `cardIds.length`. There's no animation and no live pile update: your hand and the deck/discard counts change when the batch commits.
- The `draw` card effect and the enemy policy are unchanged ([Enemy policy and class data](07-enemy-policy-class-data.md)). Only hand-content expectations move to the new rhythm.

**Blocked by:** 12 (Classes drive combatant stats)

**Status:** ready-for-agent

- [ ] Only combatant 0 holds cards at creation (its `handDraw`); everyone else starts empty
- [ ] Each combatant draws its own `handDraw` at its turn start, including through a reshuffle (tested with differing `handDraw` values)
- [ ] The unplayed hand, including mid-turn draws, goes to discard at turn end
- [ ] `HandDiscarded` carries the unplayed hand's `cardIds` and sits between the status-hook events and the next `TurnStarted`
- [ ] No `HandDiscarded` for an empty hand, when the actor dies at turn end, or after the battle ends
- [ ] Session-view test: `HandDiscarded` reaches every viewer, spectators included, with `cardIds` intact
- [ ] View-model test: `HandDiscarded` logs as "HandDiscarded (N)"
- [ ] `HAND_SIZE` and `dealEmptyHand` are gone
- [ ] Enemy-policy expectations are unchanged apart from hand contents
