# Chosen decks into battle, and the lobby protocol

Type: grilling
Status: resolved
Blocked by: 02, 03

## Question

What protocol messages drive the room lobby, and how do per-seat deck choices reach battle creation without breaking the layer rules?

Today battle creation takes only the mode and reads each combatant's deck from the mode spec (`src/rules/battle.ts`). Settle:
- The seam for per-seat deck overrides (a loadout passed through `createBattleSession` → rules? a derived combatant spec?), and where deck-id validation happens.
- The client/server lobby messages: list rooms, create, join, leave, select deck, host AI-deck override, ready, start, and the room-state broadcast. Also how these reuse `validateJoinCredential` and fit the 4 KB message limit.
- How the existing `join` / `waiting` / `joined` messages change or retire.
- How the battle-end and abandoned-battle outcomes reach clients, and `leave` sent from the battle screen (see "Room lobby lifecycle").

## Answer

Resolved 2026-09-26 (grilling). Guiding rule: simplest thing that serves playtesting.

- **Deck seam**: `createBattleSession(mode, seed, catalog, cards, deckIds)`, where `deckIds` has one deck id per combatant index. `createBattle` uses `deckIds[i]` in place of `spec.deck`. Mode specs stay the source of stats and teams. `createBattle` still throws on an unknown id as a guard. Real validation happens earlier: room-runtime checks the id against `catalog.decks` when `select_deck` / `set_ai_deck` arrives.
- **Client lobby messages**: `create_room {mode}`, `join_room {roomId}`, `leave`, `select_deck {deckId}`, `set_ai_deck {seat, deckId}`, `set_ready {ready: boolean}` (explicit, so a duplicate send is harmless), `start`. None of them carries a credential. Every lobby message passes through one gate that returns the socket's bound session or sends `identity_error: no_session`, and this gate is what `validateJoinCredential` becomes. The parser allow-lists fields as today. All of these messages sit far under the 4 KB inbound cap. The battle screen's Leave sends the same `leave`.
- **Room state**: the server sends a full `room_state` snapshot (never deltas) to every seated socket on every change: `roomId, mode, status, hostSeat, you` (your combatant index), `seats[]` (`index, name, team, controller, occupant: {displayName, connected} | null, deckId, ready`), and `lastResult`.
- **Room list**: push only, with no `list_rooms` message. Every session-bound socket that isn't seated is *browsing*. Browsing sockets get `room_list` (`[{roomId, mode, status, hostName, seatsFilled, seatsTotal}]`) whenever any room is created, closed, changes seats, or changes status, and once on becoming browsing (after session establish/resume without a seat, or after leaving).
- **Reconnect token retired**: `join.token`, the `rejoin` path, and client per-room token storage are removed. After `session_resume`, the server finds the room where that `playerId` owns a seat, re-attaches the socket, and sends `room_state`, plus the battle `update` snapshot when the room is `in_battle`.
- **Retired messages**: `join`, `joined`, `waiting`. `intent`, `update`, and `rejected` are unchanged.
- **Battle end**: the final `update` carries `BattleEnded` as today. The server then immediately sends `room_state` with `status: lobby` and `lastResult: {kind: 'won', winnerTeam}`. The client holds that state until the player clicks "Return to lobby".
- **Abandon**: `room_state` with `status: lobby`, `lastResult: {kind: 'abandoned'}`. `lastResult` clears on the next `start`. How the client presents an abandon over a live board belongs to the client-flow ticket.
- **Authority**: `select_deck` applies to your own seat only. `set_ai_deck` and `start` are host only, and `set_ai_deck` targets AI seats only. `start` requires `lobby` status with every human seat occupied and ready. Every lobby message except `leave` is refused while `in_battle`. Refusals reuse `{t:'error', message}` and leave the state unchanged. There's no new typed error.
- **Released seat deck**: it resets to the mode-spec default, so a new occupant starts fresh. AI-seat overrides persist for the life of the room.
- **Display name**: the client always sends one (the name chip gates everything). The server shows `"Player"` if it's missing. The wire grammar is unchanged.
- **Docs**: CONTEXT.md updates the **Player session** entry (no room reconnect token) and adds **Room list**.
