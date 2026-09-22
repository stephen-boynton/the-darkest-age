# 03: Make session disconnect, reconnect, and expiry transitions deterministic

**What to build:** Sessions have explicit active, disconnected/reconnectable, expired, and terminated outcomes. Temporary disconnects preserve ownership only within the defined reconnect window, while expiration releases owned Room state through an explicit lifecycle outcome. Serialized ownership transitions ensure stale sockets and requests cannot detach newer bindings or reclaim released seats.

**Blocked by:** 02: Bind player sessions to authoritative Room ownership.

**Status:** ready-for-agent

- [ ] Session lifecycle state distinguishes established/active, disconnected and reconnectable, expired, and terminated outcomes at the externally observable boundary.
- [ ] Disconnect preserves the session and Room ownership only for the defined reconnect window; reconnect within that window succeeds for the same player.
- [ ] Expired or terminated sessions cannot resume or use Room ownership, and their owned Room state is released through an explicit cleanup handoff.
- [ ] A stale socket close cannot detach a newer socket binding, and a stale request cannot replace a newer binding or reclaim a released seat.
- [ ] Resume versus disconnect, socket replacement versus stale close, expiration versus resume, and repeated lifecycle requests have deterministic outcomes without sleeping in tests.
- [ ] Lifecycle tests use injected time, credential, identity, socket, and ownership collaborators at the authoritative runtime boundary.
- [ ] Process-local restart behavior is covered as session loss rather than durable identity, Room, queue, or battle recovery.
