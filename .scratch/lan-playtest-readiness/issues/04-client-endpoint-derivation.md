# 04: Client endpoint derivation from browser origin + documented override

**What to build:** The browser client derives its multiplayer WebSocket URL from the current page origin by default, selecting `ws` or `wss` to match the page protocol, with a documented endpoint override (query/config parameter) for split client/server development. Both the player-session client and the battle client use this one derivation, replacing the current hardcoded `ws://localhost:8787`. A second device on the LAN can open the host's advertised URL and connect without checking out the repository or editing source files.

**Blocked by:** None (can start immediately). The documented override must agree with ticket 01's effective contract; only the documentation overlap, not the code, gates on it.

**Status:** ready-for-agent

- [ ] WebSocket endpoint is derived from the served page origin by default — hostnames, ports, and `ws`/`wss` selection stay consistent with the page protocol.
- [ ] An explicit, documented override exists for split client/server development; no application-code or source edit is needed to point the client at the host's LAN address.
- [ ] The hardcoded localhost WebSocket assumption is removed from both the session client and the battle client entry paths.
- [ ] Room-entry configuration (room id, mode, reconnect tokens) is preserved unchanged through the new derivation.
- [ ] Endpoint resolution is testable without a real LAN or browser: tests cover current-origin derivation, explicit override, and correct `ws`/`wss` scheme selection.
