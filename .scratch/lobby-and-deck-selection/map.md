# Lobby and Deck Selection

Label: wayfinder:map

## Destination

A spec at `.scratch/lobby-and-deck-selection/spec.md` for a **room lobby** and **deck selection**, ready to hand off to `/to-tickets`. It covers how players browse, create, and join rooms, pick canonical decks, ready up, start a battle, and return for a rematch.

## Notes

- Domain: game client (Konva battle screen, ADR 0005), authoritative server `room-runtime`, session/rules layers, canonical content (`decks.json`), card editor. Respect the layer import direction in ARCHITECTURE.md.
- Glossary terms: **Room lobby**, **Host**, **Deck selection** (CONTEXT.md). Every session should consult `grilling` + `domain-modeling`.
- Charting decisions (from the initial grilling, not tickets):
  - This replaces phases 2–4 of the matchmaking-and-player-identity epic in lobby form. Identity/session (phase 1) is reused as the ownership seam.
  - Room lobby, not a queue. Players browse a server-side list of open rooms and click to join, or create a new one.
  - The host picks the mode at room creation, locked. Seats are auto-assigned in join order.
  - The host presses Start, enabled once every human seat is filled and ready. Solo pve goes through the same lobby.
  - Host leaves → host passes to the next seated human.
  - After a battle ends, players return to the same room lobby with their seats kept (rematch).
  - Deck selection picks from canonical decks only. Any deck works for any seat and mode. Humans pick their own deck. AI seats default to the mode-spec deck, and the host may override it.
  - Canonical decks gain a player-facing name and description (promoted out of editor-only state).
  - Display name: the player enters it once, the browser remembers it, and it's sent with session establishment as non-authoritative metadata.
- The spec must include updating the docs that describe the running system (left as-is until implementation): `SPEC.md` wire protocol + client connection sections (join/joined/waiting, seat tokens, `?room=&mode=`), `ARCHITECTURE.md` (join/waiting messages, reconnect tokens, idle disposal, `battle-client.ts` seat-token handling), `README.md` and `docs/lan-playtest.md` (URL direct-join → lobby flow).
- When the frontier empties, write the spec with `/to-spec`.

## Decisions so far

<!-- one line per closed ticket -->

- [Lobby and deck selector look](issues/01-lobby-and-deck-selector-look.md): DOM/CSS (not Konva). One split screen: room-list rail, inline name chip, lobby with a seat strip + deck gallery, result strip on return.
- [Canonical deck metadata](issues/03-canonical-deck-metadata.md): decks.json becomes `{ id: { name, description, deckType, cards } }`, all required, names unique; deckType is a non-restricting playtest tag; editor uses the canonical keys directly; 4 decks hand-migrated with functional copy.
- [Room lobby lifecycle](issues/02-room-lobby-lifecycle.md): rooms are `lobby` ↔ `in_battle`; disconnect holds the seat for the existing grace window, leave releases at once; any seat release mid-battle abandons the battle (no winner) back to lobby; host passes to lowest seated human; room closes when the last owner goes; URL direct-join removed.
- [Chosen decks into battle, and the lobby protocol](issues/04-chosen-decks-into-battle-and-lobby-protocol.md): per-combatant `deckIds` into `createBattleSession`; socket-bound lobby messages (create/join/leave/select_deck/set_ai_deck/set_ready/start); full `room_state` snapshots + pushed `room_list`; `join`/`joined`/`waiting` and the room reconnect token retired; `lastResult` won/abandoned on `room_state`.
- [Client lobby flow](issues/05-client-lobby-flow.md): one merged connection; pure-reducer screen states naming/connecting/browsing/lobby/battle/battle_over; Konva stage created once and hidden; won and abandoned both hold the board behind a Return-to-lobby banner; credential in `sessionStorage` so reload resumes; lobby errors are toasts; name editable only while browsing (re-establishes).
- [Lobby observability](issues/06-lobby-observability.md): ownership/lifecycle signals only (room_created, seat_claimed, seat_released with reason, host_passed, battle_started, battle_ended won/abandoned, room_closed); room_disposed/room_seats_released/ownership_conflict and `handoffs`/`queue_detach` retire; no display names or credentials; console sink unchanged.
- [Lobby test strategy](issues/07-lobby-test-strategy.md): RoomRuntime.handleMessage/disconnect with fake sockets + FakeClock + onSignal as the main seam; validateContent and createBattleSession(deckIds); one new pure client lobby-flow reducer plus the merged connection client over SocketChannel; editor vitest + round-trip; integrated-runtime rewritten to the lobby flow; Konva banner and DOM lobby untested beyond bootstrap smoke.

## Not yet specified

<!-- all graduated: see Client lobby flow, Lobby observability, Lobby test strategy -->

## Out of scope

- Automatic matchmaking queue: players find rooms manually. A separate future effort.
- Player-facing deckbuilding: the card editor stays the only place decks are authored.
- Room codes / invite links: the list is enough on LAN.
- Picking a specific seat: auto-assigned in join order.
- Changing the mode inside a lobby: create a new room instead.
- AI takeover of an abandoned seat, and forfeit wins: any player leaving simply abandons the battle ([Room lobby lifecycle](issues/02-room-lobby-lifecycle.md)).
