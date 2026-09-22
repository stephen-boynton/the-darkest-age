# 06: Integration test — advertised endpoint contract wired to the authoritative runtime

**What to build:** One integration-level test that starts the HTTP/WS boundary with injected dependencies, verifies the advertised endpoint contract (effective bind, browser URL, WebSocket endpoint, health surface), connects a socket-like client through the WebSocket path, and proves the existing `RoomRuntime` still receives the normal establish/join flow unchanged. This is the highest seam proving the endpoint adapter is an adapter around the authoritative runtime — no second room, identity, seat, or battle state path was introduced.

**Blocked by:**
- 01: Server endpoint configuration seam (normalization + validation)
- 02: Health/readiness endpoint at the HTTP boundary

**Status:** ready-for-agent

- [ ] The integration test starts the boundary with injected dependencies (no real LAN, no machine-specific network state, no sleeping).
- [ ] It verifies the advertised endpoint contract: effective configuration, startup diagnostics, and health response behavior.
- [ ] It connects a socket-like client through the WebSocket path and proves `RoomRuntime` receives the normal session-establish/room-join flow unchanged.
- [ ] Runtime ownership and mutation boundaries (Room/BattleSession) remain authoritative; the test would catch any second room/identity path.
- [ ] `pnpm verify` passes with the new test included in the repository-wide gate.
