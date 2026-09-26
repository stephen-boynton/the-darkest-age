# 11: Server room lobby (expand)

**What to build:** The server supports a lobby lifecycle: session-bound players browse a live room list, create a room for a mode (becoming Host), join the lowest empty human seat, ready up, and the Host starts the battle. This is the expand step: the new lobby messages work beside the existing `join` path, which keeps working until ticket 13. Deck selection is ticket 14; battle end/abandon are tickets 15–16. See spec "Net protocol", "Server: room runtime", "Server: ownership signals", and decision tickets 02, 04, 06.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Protocol parser accepts `create_room {mode}`, `join_room {roomId}`, `leave`, `set_ready {ready}`, `start` with allow-listed fields; malformed fields rejected (`protocol.test.ts`)
- [ ] New server messages `room_state` (full snapshot: `roomId, mode, status, hostSeat, you, seats[], lastResult`) and `room_list` (`roomId, mode, status, hostName, seatsFilled, seatsTotal`)
- [ ] One session gate for every lobby message: returns the socket's bound, active Player session or sends `identity_error: no_session`
- [ ] Browsing sockets get `room_list` on becoming browsing and on every room create/close/seat change/status change; seated sockets don't
- [ ] Rooms get a server-generated opaque id; mode is locked for the room's life
- [ ] Joiner takes the lowest empty human seat; a seat held for a disconnected owner counts as occupied; creating/joining releases any current seat first
- [ ] Every change sends `room_state` to every seated socket, including each occupant's `connected` flag and display name ("Player" fallback)
- [ ] Disconnect holds the seat for the Player session grace window; expiry/termination releases it via `onLifecycleEnd`; `leave` releases at once
- [ ] Host is the creator; on host release the role passes to the lowest-numbered seated human
- [ ] `set_ready` is idempotent; joins, leaves, and host changes don't clear ready
- [ ] `start` is host-only and requires `lobby` status with every human seat occupied and ready; it builds the battle, sets `in_battle`, and delivers opening updates as today; every lobby message except `leave` is refused while `in_battle`
- [ ] Refusals are `{t: 'error', message}` and leave state unchanged
- [ ] After `session_resume`, the socket is re-attached to the seat its `playerId` owns (closing any previous socket with the replacement close code) and gets `room_state`, plus a battle `update` snapshot when in battle
- [ ] Room closes and leaves the list as soon as its last owned seat is released
- [ ] Signals `room_created {mode}`, `seat_claimed {seat}`, `seat_released {seat, reason}`, `host_passed {seat}`, `battle_started`, `room_closed`, with `roomId` / `playerId` as specified and never a credential or display name
- [ ] Tests through `RoomRuntime.handleMessage` / `disconnect` with fake sockets, `FakeClock`, and an `onSignal` collector
- [ ] `pnpm verify` passes
