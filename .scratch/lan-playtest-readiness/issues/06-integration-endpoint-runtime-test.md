# 06: Integration test — advertised endpoint contract wired to the authoritative runtime

**What to build:** One integration-level test that starts the HTTP/WS boundary with injected dependencies, verifies the advertised endpoint contract (effective bind, browser URL, WebSocket endpoint, health surface), connects a socket-like client through the WebSocket path, and proves the existing `RoomRuntime` still receives the normal establish/join flow unchanged. This is the highest seam proving the endpoint adapter is an adapter around the authoritative runtime — no second room, identity, seat, or battle state path was introduced.

**Blocked by:**
- 01: Server endpoint configuration seam (normalization + validation)
- 02: Health/readiness endpoint at the HTTP boundary

**Status:** done

- [x] The integration test starts the boundary with injected dependencies (no real LAN, no machine-specific network state, no sleeping).
- [x] It verifies the advertised endpoint contract: effective configuration, startup diagnostics, and health response behavior.
- [x] It connects a socket-like client through the WebSocket path and proves `RoomRuntime` receives the normal session-establish/room-join flow unchanged.
- [x] Runtime ownership and mutation boundaries (Room/BattleSession) remain authoritative; the test would catch any second room/identity path.
- [x] `pnpm verify` passes with the new test included in the repository-wide gate.

**Implementation:** `test/integration-endpoint-runtime.test.ts` — three integration scenarios against `startDevServer` with fully injected collaborators (fake HTTP listener capturing the boundary handler, fake ws transport exposing the connection handler, injected `advertiseInterfaces`):
1. Advertised endpoint contract — effective bind (`8899` on `0.0.0.0`), LAN-discovered advertise host in the startup banner (`http://192.168.7.42:8899`, `ws://192.168.7.42:8899/ws`), and the health surface (`GET`/`HEAD`/`/healthz` alias/405 for non-probe methods) at the single HTTP boundary.
2. Runtime flow — a socket-like client through the ws path: `session_establish` → `session_established`, `join` → `joined` (runtime-minted token, seat 0), initial `update` with the authoritative MAIN-phase view and opening events, plus the `session_established` ownership signal proving the identity path runs through the runtime's session registry.
3. Failure semantics — a runtime init failure keeps the listener up, serves a 503 `ready: false` health response, and refuses ws clients with 1013 instead of silently accepting messages the runtime would never see.
