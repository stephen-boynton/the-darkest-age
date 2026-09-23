# 07: LAN playtest docs, dev command, and manual two-device checklist

**What to build:** One documented, supported package-manager command starts the LAN-playtest stack from a clean checkout. The instructions state browser, firewall, and trusted-LAN assumptions and exactly what this milestone does not guarantee (no internet reachability, authentication, persistence, scaling, TLS, NAT traversal). They include a small manual acceptance checklist for two devices on one LAN, recording evidence — host OS/browser, effective bind address and port, health check success from the second device, and any firewall or browser restrictions encountered — to inform the follow-on connection-and-ownership-hardening spec. Direct room entry and the existing PvE/co-op/PvP mode behavior remain unchanged.

**Blocked by:**
- 02: Health/readiness endpoint at the HTTP boundary
- 03: Startup diagnostics and actionable failure for the dev server
- 04: Client endpoint derivation from browser origin + documented override
- 05: Client connection diagnostics before room entry

**Status:** ready-for-agent

- [x] One documented command starts the LAN-playtest server and client from a clean checkout using the repository's supported package-manager commands; the workflow is reproducible for another developer.
- [x] Instructions show how to share one usable browser URL or connection instruction from host to player.
- [x] Instructions state browser, firewall, and trusted-LAN assumptions, plus explicit non-guarantees (internet reachability, auth, persistence, scaling, TLS, NAT traversal) and that a restart loses process-local sessions and seat ownership.
- [x] Instructions preserve direct room entry — no matchmaking or new lobby requirement introduced; PvE/co-op/PvP mode selection stays governed by the authoritative runtime.
- [x] The manual two-device checklist exists and records: host OS/browser, effective bind address and port, health-check success from the second device, and any firewall/browser restrictions encountered.
- [x] `pnpm verify` passes as the repository-wide gate.
