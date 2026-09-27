# 10: Merged connection client (prefactor)

**What to build:** The client talks to the server over one connection that owns both the Player session and room/battle traffic, so the lobby can be layered on top. Reloading a tab resumes the same Player session; each tab is a separate player. The current URL join still works after this ticket; it is removed in ticket 13. See spec "Client: one connection".

**Blocked by:** None (can start immediately)

**Status:** done

- [x] `PlayerSessionClient` and `BattleClient` are merged into one connection client over a single `SocketChannel`
- [x] On open it sends `session_resume` when a credential is stored, otherwise `session_establish` with the display name; then it carries room and battle traffic
- [x] Session credential lives in `sessionStorage` (not memory); display name lives in `localStorage`
- [x] Existing capped reconnect backoff and HTTP-probe diagnostics carry over unchanged
- [x] The existing URL join flow still reaches a battle end to end
- [x] Tests over fake sockets: establish vs resume from `sessionStorage`, reconnect backoff, message routing (prior art: `battle-client.test.ts`, `player-session-client.test.ts`, `socket-channel.test.ts`)
- [x] `pnpm verify` passes

## Comments

- Implemented together with tickets 11–17 in one change, so the intermediate state where the merged client still drives the URL join was never built: the lobby replaced the URL join in the same commit (ticket 13's contract step). The merged client's own acceptance items are covered by `test/connection-client.test.ts`.
