# 04: Client endpoint derivation from browser origin + documented override

**What to build:** The browser client derives its multiplayer WebSocket URL from the current page origin by default, selecting `ws` or `wss` to match the page protocol, with a documented endpoint override (query/config parameter) for split client/server development. Both the player-session client and the battle client use this one derivation, replacing the current hardcoded `ws://localhost:8787`. A second device on the LAN can open the host's advertised URL and connect without checking out the repository or editing source files.

**Blocked by:** None (can start immediately). The documented override must agree with ticket 01's effective contract; only the documentation overlap, not the code, gates on it.

**Status:** ready-for-agent

- [x] WebSocket endpoint is derived from the served page origin by default — hostnames, ports, and `ws`/`wss` selection stay consistent with the page protocol.
- [x] An explicit, documented override exists for split client/server development; no application-code or source edit is needed to point the client at the host's LAN address.
- [x] The hardcoded localhost WebSocket assumption is removed from both the session client and the battle client entry paths.
- [x] Room-entry configuration (room id, mode, reconnect tokens) is preserved unchanged through the new derivation.
- [x] Endpoint resolution is testable without a real LAN or browser: tests cover current-origin derivation, explicit override, and correct `ws`/`wss` scheme selection.

## Comments

- Added pure `deriveServerUrl(search, pageOrigin)` to `src/client/battle-client.ts`: `?server=` override wins verbatim; otherwise the endpoint is derived from the page origin with `https`→`wss` scheme matching. `readClientConfig` now takes the page origin explicitly and uses this derivation. `src/client/main.ts` passes `window.location.origin` to both the player-session client and the battle client — both hardcoded `ws://localhost:8787` instances removed. Room/mode/token handling untouched; tests updated (origin now a required arg) plus two new `deriveServerUrl` tests. SPEC.md documents the derivation and the `?server=` override, aligned with ticket 01's `TDA_WS_URL`/`resolveEndpointConfig` contract. `pnpm test` 351 green, typecheck clean.
