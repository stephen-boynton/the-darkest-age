# Lobby test strategy

Type: grilling
Status: resolved
Blocked by: 05, 06

## Question

Which seams carry the lobby's tests, and how are they made deterministic?

Settle: room-runtime message-handling tests (fake sockets, fake clock for grace-window expiry and abandon), protocol parser tests for the new messages, the `createBattle` deck-override test, the client flow seam (a state machine testable without DOM/Konva?), and the content/editor tests for the new deck shape. Also which existing tests (join/rejoin/waiting/idle disposal) are deleted and which are rewritten.

## Answer

Resolved 2026-09-26 (seams confirmed by the human during `/to-spec`).

- **Server seam (existing, primary)**: `RoomRuntime.handleMessage` / `disconnect` with fake sockets, the injectable `FakeClock` (grace-window expiry, turn timer), and the `onSignal` sink. It carries the lobby protocol, lifecycle, authority refusals, host passing, abandon, battle-end → lobby, resume re-seating, signal ordering, and malformed-message refusals. New-message grammar gets allow-list cases in the existing protocol parser tests.
- **Content / rules (existing)**: `validateContent` for the new deck shape; `createBattleSession(..., deckIds)` for per-combatant deck overrides.
- **Client (one new seam)**: a pure lobby-flow reducer (server message / UI event → screen state plus lobby view data: seat chips, gallery, Start/Ready enablement, result strip, toast). The merged connection client is tested over `SocketChannel` with fake sockets, as `battle-client` / `player-session-client` are today.
- **Editor (existing)**: vitest deck-store / deck-draft tests and the root editor → catalog round-trip test.
- **Integrated (existing, rewritten)**: `integrated-runtime.test.ts` walks create → join → pick → ready → start → win → rematch, plus an abandon.
- **Not unit-tested**: the Konva end banner and Leave button (ADR 0005) and DOM lobby rendering, beyond the client bootstrap smoke test.
- **Deleted / rewritten**: tests of `join` / `joined` / `waiting`, reconnect tokens and `rejoin`, `ownership_conflict`, idle disposal, `readClientConfig` / `?room=&mode=` and seat-token storage are deleted or rewritten onto the lobby flow.
