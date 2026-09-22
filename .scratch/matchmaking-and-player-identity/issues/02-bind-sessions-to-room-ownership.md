# 02: Bind player sessions to authoritative Room ownership

**What to build:** A session-established player can use the existing direct-connect Room flow, while unauthenticated or incorrectly identified requests are rejected before changing Room state. The session credential is the authority for Room-seat ownership and is replaced or structurally bound to the existing reconnect credential. Reconnecting restores the same player seat and permitted authoritative view without creating duplicate seats or moving battle rules into the transport layer.

**Blocked by:** 01: Establish and resume a server-owned player session.

**Status:** ready-for-agent

- [ ] Room entry and seat-affecting operations require successful session validation before mutation.
- [ ] The existing Room and seat-assignment semantics remain authoritative; identity/session handling does not create a second battle state or call the Rules layer directly.
- [ ] A session credential cannot claim another player's Room seat, assignment, or battle update, and rejected attempts do not reveal protected state.
- [ ] A valid reconnect rebinds the established session to its existing seat and replaces the old socket rather than creating a second socket binding or seat.
- [ ] A successful reconnect restores the same authoritative per-seat snapshot and permitted actions as before disconnect.
- [ ] The session credential and existing Room reconnect behavior cannot disagree about seat ownership.
- [ ] Integration tests establish a session, enter the existing Room flow, disconnect, resume, and verify the restored authoritative view through the public runtime boundary.
