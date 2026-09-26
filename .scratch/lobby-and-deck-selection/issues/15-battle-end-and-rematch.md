# 15: Battle end and rematch

**What to build:** When a battle is won, players see the final board under a Victory/Defeat banner, click "Return to lobby", and land in the same room with the same seats and decks, ready cleared, and a result strip, so a rematch is one ready and one start away. See spec "Server: room runtime" (Battle end), "Client: presentation" (Won battle), and decision ticket 05.

**Blocked by:** 12 (Client lobby screen)

**Status:** ready-for-agent

- [ ] Server: after the final `update` carrying `BattleEnded`, the room returns to `lobby` at once, keeps seats and decks, clears every ready, and sends `room_state` with `lastResult: {kind: 'won', winnerTeam}`; `start` clears `lastResult`
- [ ] Signal `battle_ended {result: 'won', winnerTeam}`
- [ ] Reducer gains `battle_over`: `room_state` in_battle → lobby moves battle → battle_over; Return → lobby with result strip; `room_state`s received during `battle_over` update the stored lobby silently
- [ ] Client waits for the animator to finish the final batch, then shows a Konva banner over the board: Victory or Defeat (from `winnerTeam` vs your team), turn count, and Return to lobby; input stays locked
- [ ] Lobby shows a dismissible result strip (outcome, turn count, rematch hint)
- [ ] A rematch in the same room starts a fresh battle whose first `update` resets the battle screen
- [ ] Tests: runtime battle end → lobby with `lastResult` and signal; reducer battle_over transitions and result strip
- [ ] `pnpm verify` passes
