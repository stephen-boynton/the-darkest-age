# 03: Startup diagnostics and actionable failure for the dev server

**What to build:** The development server binds according to the effective configuration (LAN-capable default, explicit loopback override) and prints concise structured startup diagnostics a host can read from a terminal and copy to players: effective listening address, port, browser URL, WebSocket endpoint, an explicit loopback-only vs LAN-accessible distinction, and the development-only limitations banner (process-local sessions, restart loses ownership, no production guarantees). Occupied ports and bind failures produce actionable messages ("choose another port / stop the conflicting process") and non-successful startup, before players attempt to connect.

**Blocked by:**
- 01: Server endpoint configuration seam (normalization + validation)

**Status:** ready-for-agent

- [ ] The server binds per the effective configuration and startup output shows effective listening address, port, browser URL, and WebSocket endpoint.
- [ ] Startup output explicitly distinguishes loopback-only access from LAN-accessible access.
- [ ] Startup output identifies the active development-only limitations (process-local sessions, restart loss, no TLS/auth/persistence/scaling promises).
- [ ] Startup failures (occupied port, unusable bind value) fail with an actionable message and non-successful process startup.
- [ ] Listener/server behavior is exercised through injected listener or server factories; tests do not depend on the machine's real network interfaces or ephemeral addresses.
- [ ] Diagnostics never log credentials, tokens, hidden battle data, or other secrets; existing safe ownership-signal rules remain in force.
- [ ] The server entrypoint stays thin: endpoint discovery, normalization, and diagnostics live in testable boundary logic, not in room lifecycle code.
