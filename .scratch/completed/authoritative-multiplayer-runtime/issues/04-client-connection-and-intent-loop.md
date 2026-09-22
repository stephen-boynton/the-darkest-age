# 04: Build the client connection and intent loop

**What to build:** A browser client that connects to the requested room, maintains its reconnect identity, consumes authoritative messages, and submits player intents without simulating the battle.

**Blocked by:** 03: Route authoritative intents through the room runtime

**Status:** resolved

- [x] The client reads room, mode, and server URL configuration from the URL and opens the corresponding WebSocket connection.
- [x] The client persists the received seat token per room and includes it when reconnecting to that room.
- [x] Joined, waiting, update, rejected, and error messages are routed into client state without inventing or resolving battle state locally.
- [x] The client can submit card-play and end-turn intents with monotonically increasing sequence numbers and does not submit input while the presentation is locked.
- [x] Temporary connection loss triggers automatic reconnect with capped exponential backoff, and a successful reconnect accepts the fresh snapshot from the server.
- [x] Browser-facing tests cover URL configuration, token persistence, message routing, intent sequencing, reconnect backoff, and the prohibition on client-side battle simulation.

## Comments

### 2026-09-21 — implemented (commits 5e455b8, ec99108)

`src/client/battle-client.ts` (`readClientConfig`, `BattleClient`), wired into `src/client/main.ts`. Tests at `test/battle-client.test.ts` (13 cases incl. a static no-client-simulation boundary test). Two-axis code review ran (Standards + Spec sub-agents); hard findings fixed in ec99108: boundary test actually enforces value-import prohibition, browser WebSocket adapter forwards handlers, intents refused with no live socket. Full suite 218/218, build/lint/vite build clean.
