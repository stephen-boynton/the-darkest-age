# 07: Prove the integrated runtime and verification workflow

**What to build:** An end-to-end verification suite that proves the authoritative runtime works across Session, room transport, reconnects, timers, redaction, client presentation seams, and deterministic replay without weakening existing architectural boundaries.

**Blocked by:** 01: Complete the authoritative Session contract; 02: Add room lifecycle and seat ownership; 03: Route authoritative intents through the room runtime; 04: Build the client connection and intent loop; 05: Add the event-batch animator; 06: Render and interact with the complete battle canvas

**Status:** resolved

## Comments

### 2026-09-22 — implemented (commits c532376, e60c04f)

`test/integrated-runtime.test.ts` — 6 integrated tests over in-memory sockets, an injectable clock, the real protocol, Session, rules seam, and content catalog (populated hands + one draw card through the documented test-only `sessionFor` seam, since shipped content has no draw effects):

- PvE: join → initial update → intent+ack → AI response in the same mutation → reconnect snapshot (no events) → 60s timer expiry → battle completion with winner + draw redaction checks.
- Two-human coop: waiting → full-room start with per-seat updates → private ack → private rejection (no mutation) → reconnect snapshot → card-id redaction across all seats.
- Animator fed a REAL runtime reconnect snapshot: batches animate before committing with input locking; snapshots commit immediately.
- Deterministic replay: two identical room runs byte-identical; Session-side drive and `replay()` reproduce the room's event stream and final view byte for byte.
- Static boundary checks scanning whole src/rules, src/session, src/net, src/client directories: ws only in src/server, Rules/Session/Net socket- and timer-free, client imports no rules behaviour, room runtime routes through the Session seam; `pnpm verify` coverage asserted.

Found and fixed a real bug in `src/server/room-runtime.ts`: `applyIntent` discarded `playAiTurn()` events, so AI actions mutated state without ever reaching clients; now broadcast in the same mutation batch. Review fixes (e60c04f): real snapshot into animator, directory-wide boundary scans, `releaseSeat()` dedupe.

Status: resolved

- [x] The integrated test drives a PvE room from join through initial update, intent submission, AI response, reconnect, timer expiry, and battle completion using in-memory sockets and an injectable clock.
- [x] The integrated test drives a two-human mode through waiting, full-room start, per-seat updates, intent acknowledgement, private rejection, reconnect, and view redaction.
- [x] The integrated test proves reconnect snapshots commit immediately while normal event batches animate before committing.
- [x] The full `pnpm verify` workflow covers the new runtime and presentation tests alongside existing type, lint, rules, content, art, editor, and production-build checks.
- [x] The final implementation keeps the room runtime as the only socket-touching transport module, keeps Session pure, leaves Rules untouched by transport concerns, and preserves client bundle-boundary restrictions.
- [x] Deterministic replay remains byte-identical through the complete Session-to-room flow for a fixed seed and accepted human intent log.
