# Lobby observability

Type: grilling
Status: resolved

## Question

Which `OwnershipSignal` events does the lobby phase emit, and with what safe fields?

Candidates: room created, seat joined, seat left, ready changed, deck selected, host passed, battle started, battle ended/abandoned, room closed. Settle which exist, which replace existing events (`room_disposed` and idle disposal retire), and confirm they keep the existing rule: outcome metadata only, no credentials or display names.

## Answer

Resolved 2026-09-26 (grilling).

- **Scope**: signals cover ownership and Room lifecycle only. No events for ready toggles, deck selection, or host AI-deck overrides; `room_state` already records those.
- **Event set** (added to `OwnershipSignalEvent`): `room_created`, `seat_claimed` (join or create), `seat_released`, `host_passed`, `battle_started`, `battle_ended`, `room_closed`. A resume that re-attaches a held seat is covered by the existing `session_resumed`; there's no room event for it.
- **Retired**: `room_disposed` (replaced by `room_closed`; idle disposal is gone), `room_seats_released` (replaced by one `seat_released` per seat), `ownership_conflict` (only the retired `rejoin` path emitted it).
- **Fields** (new optional, flat on `OwnershipSignal`): `mode` on `room_created`; `seat` (combatant index) on `seat_claimed` / `seat_released` / `host_passed`; `reason: 'leave' | 'expired' | 'terminated'` on `seat_released`; `result: 'won' | 'abandoned'` plus `winnerTeam` (when won) on `battle_ended`. Seat events carry `playerId`; every room event carries `roomId`. The existing rule holds: outcome metadata plus the opaque `playerId` only. No credential, no display name (even though `room_list` shows `hostName` to players).
- **Handoffs**: the `handoffs` field, `CLEANUP_HANDOFFS`, and `queue_detach` are dropped (the queue is out of scope). `onLifecycleEnd` stays as the real handoff mechanism.
- **Name**: stays `OwnershipSignal`. Every event is ownership or a direct consequence of it (an abandon follows a seat release).
- **Sink**: unchanged, `console.log` in `src/server/index.ts`.
- **Ordering** (not grilled; the natural order of the transition): a mid-battle release emits `seat_released`, then `battle_ended {result: abandoned}`, then `host_passed` if the host left, or `room_closed` if no owned seat remains (no `host_passed` then).
- **Docs**: CONTEXT.md **Player session** entry updated to the new event list. ARCHITECTURE.md's signals sentence is updated at implementation with the rest of the docs.
