# 10: Merged connection client (prefactor)

**What to build:** The client talks to the server over one connection that owns both the Player session and room/battle traffic, so the lobby can be layered on top. Reloading a tab resumes the same Player session; each tab is a separate player. The current URL join still works after this ticket; it is removed in ticket 13. See spec "Client: one connection".

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] `PlayerSessionClient` and `BattleClient` are merged into one connection client over a single `SocketChannel`
- [ ] On open it sends `session_resume` when a credential is stored, otherwise `session_establish` with the display name; then it carries room and battle traffic
- [ ] Session credential lives in `sessionStorage` (not memory); display name lives in `localStorage`
- [ ] Existing capped reconnect backoff and HTTP-probe diagnostics carry over unchanged
- [ ] The existing URL join flow still reaches a battle end to end
- [ ] Tests over fake sockets: establish vs resume from `sessionStorage`, reconnect backoff, message routing (prior art: `battle-client.test.ts`, `player-session-client.test.ts`, `socket-channel.test.ts`)
- [ ] `pnpm verify` passes
