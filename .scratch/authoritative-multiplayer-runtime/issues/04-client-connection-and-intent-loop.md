# 04: Build the client connection and intent loop

**What to build:** A browser client that connects to the requested room, maintains its reconnect identity, consumes authoritative messages, and submits player intents without simulating the battle.

**Blocked by:** 03: Route authoritative intents through the room runtime

**Status:** ready-for-agent

- [ ] The client reads room, mode, and server URL configuration from the URL and opens the corresponding WebSocket connection.
- [ ] The client persists the received seat token per room and includes it when reconnecting to that room.
- [ ] Joined, waiting, update, rejected, and error messages are routed into client state without inventing or resolving battle state locally.
- [ ] The client can submit card-play and end-turn intents with monotonically increasing sequence numbers and does not submit input while the presentation is locked.
- [ ] Temporary connection loss triggers automatic reconnect with capped exponential backoff, and a successful reconnect accepts the fresh snapshot from the server.
- [ ] Browser-facing tests cover URL configuration, token persistence, message routing, intent sequencing, reconnect backoff, and the prohibition on client-side battle simulation.
