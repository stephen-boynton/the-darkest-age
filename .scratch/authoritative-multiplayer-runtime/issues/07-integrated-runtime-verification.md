# 07: Prove the integrated runtime and verification workflow

**What to build:** An end-to-end verification suite that proves the authoritative runtime works across Session, room transport, reconnects, timers, redaction, client presentation seams, and deterministic replay without weakening existing architectural boundaries.

**Blocked by:** 01: Complete the authoritative Session contract; 02: Add room lifecycle and seat ownership; 03: Route authoritative intents through the room runtime; 04: Build the client connection and intent loop; 05: Add the event-batch animator; 06: Render and interact with the complete battle canvas

**Status:** ready-for-agent

- [ ] The integrated test drives a PvE room from join through initial update, intent submission, AI response, reconnect, timer expiry, and battle completion using in-memory sockets and an injectable clock.
- [ ] The integrated test drives a two-human mode through waiting, full-room start, per-seat updates, intent acknowledgement, private rejection, reconnect, and view redaction.
- [ ] The integrated test proves reconnect snapshots commit immediately while normal event batches animate before committing.
- [ ] The full `pnpm verify` workflow covers the new runtime and presentation tests alongside existing type, lint, rules, content, art, editor, and production-build checks.
- [ ] The final implementation keeps the room runtime as the only socket-touching transport module, keeps Session pure, leaves Rules untouched by transport concerns, and preserves client bundle-boundary restrictions.
- [ ] Deterministic replay remains byte-identical through the complete Session-to-room flow for a fixed seed and accepted human intent log.
