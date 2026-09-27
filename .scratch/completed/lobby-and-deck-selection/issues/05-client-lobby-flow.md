# Client lobby flow

Type: grilling
Status: resolved

## Question

How does the client move between the name chip, the room list + lobby split screen, and the Konva battle, driven by the protocol in "Chosen decks into battle, and the lobby protocol"?

Settle:
- The client's screen states and which server messages (`room_list`, `room_state`, `update`, `error`, `identity_error`) move it between them.
- The hand-off between the DOM lobby and the Konva battle stage: mount/unmount or hide, and what happens to the battle screen's state on return.
- The battle screen's Leave button, holding the final board until "Return to lobby", and presenting an abandon (`lastResult: abandoned`) that arrives over a live board.
- Reloading or reconnecting while in a lobby versus in a battle (session resume re-seats the socket).
- What the client shows for each identity failure and each lobby `error` refusal.
- How `main.ts` / `battle-client.ts` change now that the URL direct-join and reconnect tokens are gone.

## Answer

Resolved 2026-09-26 (grilling). All recommendations accepted.

- **One connection**: `PlayerSessionClient` and `BattleClient` merge into one connection over a single `SocketChannel`. On open it sends `session_establish` (with display name) or `session_resume`, then carries lobby and battle traffic. `readClientConfig`, the `/room/<id>` join URL, `TokenStorage`/seat-token storage, and `?room=&mode=` are removed; `?server=` survives.
- **Screen states** (a pure reducer, message/event → state, testable without DOM or Konva):
  - `naming`: no saved name. The chip is highlighted and nothing connects. Skipped when a name is already saved in `localStorage`.
  - `connecting` / `reconnecting`.
  - `browsing`: session bound, no seat; `room_list` feeds the rail.
  - `lobby`: `room_state.status = lobby` and no board held.
  - `battle`: `room_state.status = in_battle`; `update`s drive the stage.
  - `battle_over`: the board is held behind the end banner until "Return to lobby".
  - Transitions: saved name → connecting; session ok with no seat → browsing; `room_state` → lobby/battle; `room_state` in_battle→lobby → battle_over; Return → lobby (result strip); `leave` → browsing.
- **DOM ↔ Konva**: the Konva stage is created once at boot and its container is toggled with `display:none`. The lobby DOM root shows whenever the battle doesn't. The first `update` of a new battle resets the battle screen, animator, turn deadline, and event log.
- **Battle Leave**: a Konva button in the turn header beside the timer, with native `confirm("Leave? This ends the battle for everyone.")`. On confirm the client sends `leave`, hides the stage at once, and goes to browsing.
- **Won battle**: `room_state` (lobby, `lastResult: won`) waits until the animator finishes the final batch. Then a Konva banner covers the board: Victory/Defeat (from `winnerTeam` vs your team), turn count, and a **Return to lobby** button. Input stays locked. Return shows the lobby with the result strip. `room_state`s that arrive while holding update the stored lobby silently. A holder can never be caught out by a rematch starting: the server clears ready on return, and they can't ready until they come back.
- **Abandon**: same banner path. The client runs `animator.reset()`, locks input, and shows "Battle abandoned — a player left" + Return to lobby.
- **Reload**: the session credential moves from memory to `sessionStorage`. A reload in the same tab resumes, and the server re-seats the socket and sends `room_state` (+ `update` when in battle). Each tab is a separate player, which is useful for local multi-tab playtests.
- **Transport drop**: a "Reconnecting…" overlay covers the current screen. The lobby goes inert and battle input locks, with existing backoff. The endpoint diagnostics show in the overlay. Reopening resumes via `session_resume`.
- **Identity failures** (`session_expired`/`session_terminated`/unknown credential, and `no_session`): drop the credential and establish fresh, landing in browsing with a notice: "Your session ended — you left the room."
- **Lobby `error` refusals**: a transient toast (~4 s) in the lobby footer with the server message; the client changes no state. The client's full-screen `error` state retires.
- **Name edits**: the chip is editable only while browsing. Saving a new name re-establishes a fresh session (and replaces the stored credential). The old seatless session just expires. The chip is read-only while seated. No protocol change.
