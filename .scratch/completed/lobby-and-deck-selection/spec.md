Status: ready-for-agent

# Lobby and Deck Selection

Map: [map.md](map.md). Decisions are in the resolved tickets under [issues/](issues/). This spec consolidates them.

## Problem Statement

Today a player gets into a battle only by typing a URL with `?room=<id>&mode=<mode>`. The Room starts the battle the moment its human seats fill, and every combatant uses the deck its mode spec names. Players can't see which rooms exist, can't choose a deck, and can't signal that they're ready. When a battle ends, the Room is a dead end: there's no path back to play again with the same people. On a LAN playtest this means sharing room ids by voice, reloading with hand-edited URLs, and never testing any deck other than the four hard-wired defaults.

Canonical decks are also just bare card-id lists. They have no player-facing name or description, so nothing could show a player what they are choosing between. The card editor keeps a name, deck type, and description only as editor-only draft state that never reaches `decks.json`.

The room reconnect token adds a second ownership credential alongside the Player session. Seat reclaim needs both, and the client stores tokens per room in `localStorage`.

## Solution

The client opens on one split screen rendered in the DOM (not Konva). A top bar holds an inline display-name chip. A left rail lists every Room on the server live. The main area shows the **Room lobby** of the Room you are seated in.

- A player enters a display name once; the browser remembers it.
- They browse the **Room list** and join a Room, or create a new one by picking a mode (pve, coop, pvp). The mode is locked for the life of the Room.
- Seats are auto-assigned in join order. The creator is the **Host**.
- Each human picks a **Canonical deck** for their own seat from a gallery showing each deck's name, description, deck type, and card count. The Host may override the deck of any AI seat. Solo pve uses the same lobby.
- Each human readies up. When every human seat is filled and ready, the Host presses Start and the Konva battle screen takes over.
- When the battle ends, the final board stays up behind a Victory/Defeat banner until the player clicks "Return to lobby". They land in the same Room with the same seats and decks, with ready cleared and a result strip, ready for a rematch.
- If any human seat is released mid-battle (the player leaves, or their reconnect grace runs out), the battle is **abandoned**: no winner, and everyone returns to the lobby.
- Reloading a tab resumes the same Player session and re-seats it. The room reconnect token and the URL direct-join are gone.

Canonical decks gain a required `name`, `description`, and `deckType`, and the card editor reads and writes them directly.

## User Stories

### Identity and display name

1. As a player, I want to enter a display name the first time I open the game, so that other players can tell who is in a room.
2. As a player, I want the rest of the screen to stay inert until I've saved a name, so that I can't join a room anonymously.
3. As a returning player, I want my display name remembered by the browser, so that I don't retype it every visit.
4. As a player, I want to edit my display name from the same chip while I'm browsing, so that I can fix a typo or change it.
5. As a seated player, I want the name chip to be read-only, so that my name doesn't change under other players mid-lobby.
6. As a player, I want the server to show "Player" if a name somehow didn't arrive, so that a room never shows a blank seat occupant.

### Browsing the room list

7. As a browsing player, I want to see every room on the server in a left rail, so that I can find the game my friends made.
8. As a browsing player, I want each room entry to show the host's name, the mode, and filled/needed human-seat pips, so that I can choose one at a glance.
9. As a browsing player, I want the room list to update live as rooms are created, fill, start, or close, so that I never act on a stale list.
10. As a browsing player, I want rooms that are full or in battle to be listed but dimmed and unjoinable, so that I know they exist without trying to join them.
11. As a browsing player, I want to click an open room to join it, so that I can take a seat with no room code.
12. As a player, I want a "New room" button per mode, so that I can create a pve, coop, or pvp room in one click.
13. As a room creator, I want to become the host automatically, so that someone has authority to start.
14. As a player, I want creating or joining another room to release my current seat, so that I'm only ever seated in one room.

### Seats

15. As a joining player, I want to take the lowest empty human seat automatically, so that I don't have to choose a seat.
16. As a seated player, I want to see a seat strip showing each seat's occupant, host crown, AI marker, deck name, and ready dot, so that I know the room's state at a glance.
17. As a seated player, I want to see whether each occupant is currently connected, so that I know if someone dropped.
18. As a player, I want a disconnected player's seat to stay theirs for the reconnect grace window, so that a brief drop doesn't cost them their seat.
19. As a joining player, I want a disconnected-but-held seat to count as occupied, so that I never take someone else's held seat.
20. As a seated player, I want a Leave button that releases my seat at once, so that I can go back to browsing.
21. As a player whose seat was released, I want the next occupant of that seat to start with the mode's default deck, so that my choice doesn't leak to them.

### Host

22. As a host, I want my seat marked with a crown, so that everyone knows who can start.
23. As a player, I want the host role to pass to the lowest-numbered seated human when the host's seat is released, so that the room never gets stuck without a host.
24. As a host, I want to ready up like everyone else, so that the rules for starting are the same for all humans.

### Deck selection

25. As a seated player, I want a deck gallery showing every canonical deck's name, description, deck-type tag, and card count, so that I can make an informed choice.
26. As a seated player, I want my currently picked deck highlighted in the gallery, so that I can see what I'm bringing.
27. As a seated player, I want to pick any canonical deck for my seat regardless of mode or deck type, so that playtests can try any combination.
28. As a seated player, I want changing my deck to clear my ready, so that nobody starts a battle with a deck I haven't confirmed.
29. As a seated player, I want to be refused if I try to change another human's deck, so that each player owns their own choice.
30. As a host, I want to click an AI seat's chip to point the gallery at it, so that I can override that AI's deck.
31. As a host, I want AI seats to default to their mode-spec deck, so that a quick start needs no deck fiddling.
32. As a host, I want my AI-deck overrides to persist for the life of the room, so that I don't redo them every rematch.
33. As a host, I want overriding an AI deck not to clear anyone's ready, so that I can tweak the opposition without re-readying the room.
34. As a player, I want a deck id that doesn't exist to be refused by the server, so that a bad client can't start a broken battle.

### Ready and start

35. As a seated player, I want a Ready/Unready toggle, so that I can signal I'm set.
36. As a seated player, I want a duplicate ready message to be harmless, so that a double click doesn't flip my state back.
37. As a host, I want Start disabled until every human seat is filled and ready, so that I can't start a battle with an empty or unprepared seat.
38. As a host, I want Start to launch the battle for every seat at once, with each combatant using its selected deck, so that the lobby choices take effect.
39. As a non-host, I want to be refused if I send start, so that only the host starts battles.
40. As a solo pve player, I want to go through the same lobby (create, pick, ready, start), so that solo play has no special path.
41. As a seated player, I want joins, leaves, and host changes not to clear my ready, so that I'm not forced to re-ready for unrelated churn.

### Battle

42. As a player, I want the battle screen to replace the lobby when the battle starts, so that I play on the full Konva board.
43. As a player, I want a Leave button in the battle turn header that asks for confirmation, so that I can leave deliberately but not by accident.
44. As a player, I want the confirmation to tell me that leaving ends the battle for everyone, so that I understand the consequence.
45. As a player who confirmed Leave, I want to go straight back to browsing, so that I'm not stuck on a dead board.
46. As a player, I want any lobby message other than leave to be refused while the room is in battle, so that nobody can change decks or ready state mid-fight.

### Battle end and rematch

47. As a player, I want the final board to stay visible after the last event animates, so that I can see how the battle ended.
48. As a player, I want a Victory or Defeat banner with the turn count over the final board, so that the outcome is clear.
49. As a player, I want input locked under the end banner, so that I can't send intents to a finished battle.
50. As a player, I want a "Return to lobby" button on the banner, so that I choose when to go back.
51. As a player back in the lobby, I want a dismissible result strip (outcome, turn count, rematch hint), so that I remember what happened.
52. As a player, I want my seat and deck kept when the battle ends, so that a rematch takes only a ready and a start.
53. As a player, I want every seat's ready cleared when the battle ends, so that a rematch can't start before everyone is back.
54. As a player still looking at the end banner, I want lobby changes (others readying, changing decks) applied silently, so that the lobby is current when I return.

### Abandoned battle

55. As a remaining player, I want the battle to end with no winner when another human leaves or their grace window expires, so that the room isn't stuck with an empty seat.
56. As a remaining player, I want an abandon to stop playback, lock input, and show "Battle abandoned — a player left" with Return to lobby, so that I understand why the battle stopped.
57. As a remaining player, I want to land back in the same lobby after an abandon, so that we can start again once the seat is refilled.

### Room close

58. As a player, I want a room to close and leave the list as soon as its last owned seat is released, so that the list doesn't fill with empty rooms.

### Reload, reconnect, and failure

59. As a player, I want reloading my tab to resume my session and put me back in my seat, in the lobby or the battle, so that an accidental reload is harmless.
60. As a playtester, I want each browser tab to be a separate player, so that I can test multi-seat rooms on one machine.
61. As a player whose connection drops, I want a "Reconnecting…" overlay that makes the current screen inert, so that I don't act while disconnected.
62. As a player, I want the endpoint diagnostics shown in the reconnecting overlay, so that I can tell a dead server from a bad URL.
63. As a player whose session expired or was terminated, I want to be given a fresh session and dropped into browsing with the notice "Your session ended — you left the room.", so that recovery is automatic and explained.
64. As a player whose lobby action was refused, I want a short toast with the server's reason in the lobby footer, so that I know why nothing happened.
65. As a player, I want a refused action to leave my screen state unchanged, so that a refusal never corrupts the lobby.

### Canonical decks and the card editor

66. As a content author, I want every canonical deck to carry a name, description, deck type, and card list, so that players see meaningful choices.
67. As a content author, I want content validation to reject a missing or empty name or description, a bad deck type, an empty deck, an unknown card id, or a duplicate name (case-insensitive, trimmed), so that bad decks never ship.
68. As a content author, I want a legacy bare card-list deck rejected with an error naming the deck, so that I know exactly what to migrate.
69. As a content author, I want the editor to load and save a deck's real name, deck type, and description, so that what I author is what players see.
70. As a content author, I want the editor to enforce the same required description and unique name as the catalog, so that a save never produces content that fails validation.
71. As a content author, I want deck type to be a descriptive tag only, so that I can label decks for playtests without restricting where they're used.

### Operations and observability

72. As an operator, I want ownership signals for room created, seat claimed, seat released (with reason), host passed, battle started, battle ended (won/abandoned), and room closed, so that I can follow room lifecycles in the server log.
73. As an operator, I want signals never to carry credentials or display names, so that logs are safe to share.
74. As a playtest organizer, I want README and the LAN playtest guide to describe the lobby flow, so that testers know how to find each other without URLs.

## Implementation Decisions

### Content layer: canonical deck shape

- `decks.json` stays a map keyed by deck id. Each value becomes `{ name, description, deckType, cards }`. All four fields are required. `name` and `description` are non-empty strings. `deckType` is `player | enemy | both`. `cards` is non-empty, and every id resolves to a known card.
- `validateContent` enforces this, rejects duplicate names (case-insensitive, trimmed), and rejects a legacy bare array with an actionable error naming the deck. `catalog.decks` becomes a map from id to `{ name, description, deckType, cards }`. Mode-spec deck ids must still resolve.
- The four decks are migrated once by hand, with no script and no legacy reader. Approved copy:

  | id                | name           | deckType | description                                                          |
  | ----------------- | -------------- | -------- | -------------------------------------------------------------------- |
  | `player_starter`  | Starter        | player   | Basic attacks, defends, and one Ember. The default solo player deck. |
  | `enemy_starter`   | Enemy Starter  | enemy    | Basic attacks, defends, and one Ember. The default AI opponent deck. |
  | `coop_skirmish`   | Co-op Skirmish | player   | Adds Mend and Fire Strike for team play.                             |
  | `shared_skirmish` | Skirmish       | both     | Attack, defend, Ember, and Fire Strike. The default PvP deck.        |

- Deck type is a playtesting label only. Nothing filters or restricts by it.

### Card editor

- The editor's deck definition and deck document switch to the canonical keys (`name`, `deckType`, `description`). There is no mapping layer. The old `display_name` / `deck_type` names and the defaulting on load are removed.
- Save writes every field. Load reads the real metadata. Editor validation requires a description and a unique name, matching the catalog.

### Rules and Session: per-combatant decks

- `createBattleSession(mode, seed, catalog, cards, deckIds)` takes one deck id per combatant index. `createBattle` uses `deckIds[i]` in place of the mode spec's deck and reads the deck's `.cards`. Mode specs remain the source of stats, teams, and controllers.
- `createBattle` still throws on an unknown deck id, as a guard. Real validation happens in the room runtime when a deck is selected.
- The room runtime's test-only session factory option takes the deck ids too.

### Net protocol

- New client messages (none carries a credential): `create_room {mode}`, `join_room {roomId}`, `leave`, `select_deck {deckId}`, `set_ai_deck {seat, deckId}`, `set_ready {ready: boolean}`, `start`. The parser allow-lists fields as it does today. All sit far under the 4 KB inbound cap.
- New server messages:
  - `room_state`: a full snapshot (never a delta) with `roomId, mode, status ('lobby' | 'in_battle'), hostSeat, you` (your combatant index), `seats[]` (`index, name, team, controller, occupant: {displayName, connected} | null, deckId, ready`), and `lastResult: {kind: 'won', winnerTeam} | {kind: 'abandoned'} | null`.
  - `room_list`: `[{roomId, mode, status, hostName, seatsFilled, seatsTotal}]`.
- Retired: `join`, `joined`, `waiting`, the `join.token` field, and the room-id-in-URL grammar used by the client config. `intent`, `update`, `rejected`, `error`, and the identity messages are unchanged.
- Refusals reuse `{t: 'error', message}` and leave state unchanged. There is no new typed error.

### Server: room runtime

- A Room is `lobby` or `in_battle`, with a server-generated opaque id and no custom name.
- **Session gate**: every lobby message passes through one gate that returns the socket's bound, active Player session or sends `identity_error: no_session`. This gate replaces `validateJoinCredential` as the single ownership boundary.
- **Browsing**: a session-bound socket with no seat is browsing. Browsing sockets get `room_list` once on becoming browsing (after establish/resume with no seat, or after leaving) and again whenever any room is created, closes, changes seats, or changes status. There is no `list_rooms` request.
- **Seats**: a joiner takes the lowest empty human seat, with no shifting. A seat held for a disconnected owner counts as occupied. This fixes today's bug where a join could overwrite a held owner. Joining or creating another room releases the current seat first.
- **Snapshots**: every change sends `room_state` to every seated socket.
- **Disconnect vs leave**: a disconnect holds the seat for the existing Player session reconnect grace window (5 minutes), in lobby and battle alike. Expiry or termination releases it through `onLifecycleEnd`. An explicit `leave` releases it at once.
- **Resume re-seats**: after `session_resume`, the runtime finds the room where that `playerId` owns a seat, re-attaches the socket (closing any previous socket with the replacement close code), and sends `room_state`, plus a battle `update` snapshot when the room is `in_battle`.
- **Released seat**: its deck resets to the mode-spec default. AI-seat overrides persist for the life of the room.
- **Ready** clears when that seat changes its deck, and for every seat on return from battle. Joins, leaves, host changes, and AI-deck overrides don't touch it.
- **Host**: the creator. When the host's seat is released, the role passes to the lowest-numbered seated human.
- **Authority**: `select_deck` applies to your own seat only. `set_ai_deck` and `start` are host-only, and `set_ai_deck` targets AI seats only. Deck ids are checked against `catalog.decks`. `start` requires `lobby` status with every human seat occupied and ready. Every lobby message except `leave` is refused while `in_battle`.
- **Start**: builds the battle with the seats' deck ids, sets `in_battle`, clears `lastResult`, and delivers opening updates as today.
- **Battle end**: the final `update` carries `BattleEnded` as today. The runtime then immediately sets the room to `lobby`, keeps seats and decks, clears every ready, and sends `room_state` with `lastResult: {kind: 'won', winnerTeam}`.
- **Abandon**: any human seat release while `in_battle` ends the battle with no winner and sends `room_state` with status `lobby` and `lastResult: {kind: 'abandoned'}`.
- **Close**: when the last owned seat is released, the room closes at once and leaves the list. The idle-disposal timer and its session termination are removed.
- Removed: reconnect tokens, the token generator's role in seats, `rejoin`, `waiting`, and idle disposal.

### Server: ownership signals

- `OwnershipSignalEvent` gains `room_created`, `seat_claimed` (join or create), `seat_released`, `host_passed`, `battle_started`, `battle_ended`, and `room_closed`.
- New optional flat fields on `OwnershipSignal`: `mode` (on `room_created`); `seat` (combatant index, on `seat_claimed` / `seat_released` / `host_passed`); `reason: 'leave' | 'expired' | 'terminated'` (on `seat_released`); `result: 'won' | 'abandoned'` plus `winnerTeam` when won (on `battle_ended`). Seat events carry `playerId`; every room event carries `roomId`.
- Retired: `room_disposed`, `room_seats_released`, `ownership_conflict`, the `handoffs` field, `CLEANUP_HANDOFFS`, and `queue_detach`. `onLifecycleEnd` stays.
- No signal for ready toggles, deck selection, or AI-deck overrides. Never a credential or display name.
- Ordering for a mid-battle release: `seat_released`, then `battle_ended {result: 'abandoned'}`, then `host_passed` if the host left, or `room_closed` if no owned seat remains (and then no `host_passed`).
- The sink is unchanged (`console.log` in the server entrypoint).

### Client: one connection

- `PlayerSessionClient` and `BattleClient` merge into one connection client over a single `SocketChannel`. On open it sends `session_establish` (with the display name) or `session_resume`, then carries lobby and battle traffic. Existing capped backoff and HTTP-probe diagnostics carry over.
- The session credential moves from memory to `sessionStorage`, so a reload in the same tab resumes and each tab is a separate player. The display name lives in `localStorage`.
- Removed: `readClientConfig`, the room/mode query parameters, seat-token storage (`TokenStorage` and its key prefix), and the per-room join URL. `?server=` survives.
- Identity failures (`session_expired`, `session_terminated`, unknown credential, `no_session`) drop the stored credential and establish a fresh session, landing in browsing with the notice "Your session ended — you left the room."
- Saving a new name (only possible while browsing) re-establishes a fresh session and replaces the stored credential. The old seatless session just expires.

### Client: lobby flow reducer (new module)

A pure reducer maps server messages and UI events to a screen state, testable without DOM or Konva. It also projects the lobby view data the DOM renders.

- States: `naming` (no saved name; nothing connects), `connecting`, `reconnecting`, `browsing` (session bound, no seat; `room_list` feeds the rail), `lobby` (`room_state.status = lobby`, no board held), `battle` (`room_state.status = in_battle`), and `battle_over` (board held behind the end banner).
- Transitions: saved name → connecting; session ok with no seat → browsing; `room_state` → lobby or battle; `room_state` in_battle → lobby → battle_over; Return → lobby (with result strip); `leave` → browsing; transport drop → reconnecting; identity failure → fresh establish → browsing with the notice.
- Projected view data: rail entries (joinable or dimmed), seat chips (occupant, host crown, AI marker, connected, deck name, ready), which seat the gallery edits (own seat by default; an AI seat when the host picks its chip), the gallery with the edited seat's deck highlighted, Ready enablement, Start enablement (host and all human seats filled and ready), the name chip's editability, the result strip, and the transient refusal toast (~4 s). A refusal toast changes no other state.
- `room_state`s received during `battle_over` update the stored lobby silently.

### Client: presentation

- The lobby is DOM/CSS (variant C of the approved prototype, branch `prototype/lobby-look`, commit 0537913). It has one persistent split screen: a top bar with the brand and name chip; a left rail with the room list and one "New room" button per mode; and a main area with the seat strip, the deck gallery, and a sticky footer (Leave on the left; Ready/Unready and the host's Start ▶ on the right). ADR 0005's Konva decision stays scoped to the battle screen.
- The Konva stage is created once at boot. Its container is shown or hidden with `display:none`, and the lobby DOM root shows whenever the battle doesn't. The first `update` of a new battle resets the battle screen, animator, turn deadline, and event log.
- The battle screen gains a Konva Leave button in the turn header beside the timer. It uses native `confirm("Leave? This ends the battle for everyone.")`. On confirm the client sends `leave`, hides the stage at once, and goes to browsing.
- Won battle: the `room_state` with `lastResult: won` waits until the animator finishes the final batch. Then a Konva banner covers the board with Victory or Defeat (from `winnerTeam` versus your team), the turn count, and Return to lobby. Input stays locked.
- Abandon: the client calls `animator.reset()`, locks input, and shows the same banner with "Battle abandoned — a player left".
- A transport drop shows a "Reconnecting…" overlay with the endpoint diagnostics. It makes the lobby inert and locks battle input.
- The client's full-screen `error` state retires. The DOM connection-status line is replaced by the overlay and the toasts.

### Docs

- `SPEC.md`: wire-protocol and client-connection sections (remove join/joined/waiting, seat tokens, `?room=&mode=`; add the lobby messages, `room_state`, `room_list`).
- `ARCHITECTURE.md`: net message list, server responsibilities (no reconnect tokens or idle disposal; lobby lifecycle), the signals sentence, the client file list (merged connection client, lobby-flow reducer, DOM lobby).
- `README.md` and `docs/lan-playtest.md`: the lobby flow replaces URL direct-join.
- `CONTEXT.md` and ADR 0001 were already updated during charting. Recheck them against the final behaviour.

## Testing Decisions

A good test drives a module through its public seam and asserts what an outsider observes: messages sent on the wire, signals emitted, the screen state and view data a reducer returns, the catalog `validateContent` returns or the error it throws. Tests never assert on private fields, internal maps, or call order between internals. Time and randomness are injected (`FakeClock`, seed and id providers), so every test is deterministic.

Seams (confirmed with the human; see [ticket 07](issues/07-lobby-test-strategy.md)):

- **Room runtime (primary seam)**: `RoomRuntime.handleMessage` / `disconnect` with fake sockets, `FakeClock`, and an `onSignal` collector. It covers create/join/leave, lowest-seat assignment, held seats counting as occupied, `room_list` pushes to browsing sockets only, `room_state` snapshots, deck selection and validation, AI-deck overrides, ready clearing rules, authority refusals, refusals while in battle, start conditions, per-seat decks reaching the battle, battle end → lobby with `lastResult`, abandon on leave and on grace expiry, host passing, room close, resume re-seating (lobby and battle), and signal sets, fields, and ordering. Prior art: `room-runtime.test.ts`, `session-room-binding.test.ts`, `session-lifecycle.test.ts`, `ownership-signals.test.ts`.
- **Protocol parser**: allow-list and malformed-field cases for each new client message. Prior art: `protocol.test.ts`.
- **Content and rules**: `validateContent` for the new deck shape, every rejection above, and the shipped `decks.json`; `createBattleSession(..., deckIds)` deals each combatant from its chosen deck and stays byte-identical for the same seed and decks. Prior art: `content.test.ts`, `battle.test.ts`.
- **Client lobby-flow reducer (new seam)**: every transition and every projected view field listed above, with plain message fixtures and no DOM or Konva. Prior art in style: `battle-view-model.test.ts`, `event-batch-animator.test.ts`.
- **Merged connection client**: establish vs resume from `sessionStorage`, credential replacement on identity failure and on name change, reconnect backoff, and lobby/battle message routing over fake sockets. Prior art: `battle-client.test.ts`, `player-session-client.test.ts`, `socket-channel.test.ts`.
- **Card editor**: vitest deck-store and deck-draft tests for the canonical keys, required description, and unique name; the root editor → catalog → rules round-trip test with the new shape. Prior art: `canonical-deck-store.test.ts`, `deck-draft.test.ts`, `cms-canonical-round-trip.test.ts`, `integration-round-trip.test.ts`.
- **Integrated**: `integrated-runtime.test.ts` rewritten to walk create → join → pick decks → ready → start → win → return → rematch, plus one abandon, keeping its architectural-boundary and replay checks.
- **Not unit-tested**: the Konva end banner and Leave button (ADR 0005), and DOM lobby rendering beyond the client bootstrap smoke test (`client-bootstrap.test.ts`, updated to boot into the lobby with no room URL).
- **Deleted or rewritten**: tests of `join` / `joined` / `waiting`, reconnect tokens and `rejoin`, `ownership_conflict`, idle disposal (including its timer races with the reconnect window), `room_seats_released` handoffs, `readClientConfig` and the `?room=&mode=` config, and seat-token storage.
- `pnpm verify` (ADR 0004) stays the single gate and must pass.

## Out of Scope

- An automatic matchmaking queue; players find rooms manually.
- Player-facing deckbuilding; the card editor stays the only place decks are authored.
- Room codes, invite links, or custom room names.
- Choosing a specific seat; seats are auto-assigned in join order.
- Changing the mode inside a lobby; create a new room instead.
- AI takeover of an abandoned seat, and forfeit wins.
- Kicking players, transferring host by hand, spectators, and chat.
- Filtering or restricting decks by deck type.
- Durable rooms or sessions across a server restart.

## Further Notes

- This replaces phases 2–4 of the completed matchmaking-and-player-identity epic in lobby form. Its Player session (phase 1) is reused as the ownership seam.
- The guiding rule from charting: keep it as simple as possible for playtesting; keep existing logic where it exists.
- Respect the layer import direction in ARCHITECTURE.md: the client lobby reducer and DOM view import only `net` types and content, never `session` or `rules` implementations.
- The approved look prototype is on branch `prototype/lobby-look` (not for merge). Its variant C is the visual reference, and its `model.ts` acted out several lifecycle rules confirmed here.
