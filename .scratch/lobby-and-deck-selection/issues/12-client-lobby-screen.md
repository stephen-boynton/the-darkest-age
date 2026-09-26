# 12: Client lobby screen (migrate)

**What to build:** The client opens on the DOM lobby instead of needing a room URL. A player saves a display name, sees every room live in the left rail, creates a room per mode or joins an open one, sees the seat strip, readies up, and the Host presses Start to hand off to the Konva battle. Solo pve uses the same flow. Deck gallery is ticket 14; end banner is ticket 15. See spec "Client: lobby flow reducer", "Client: presentation", and decision tickets 01 and 05. Visual reference: variant C on branch `prototype/lobby-look` (commit 0537913).

**Blocked by:** 10 (Merged connection client), 11 (Server room lobby)

**Status:** ready-for-agent

- [ ] New pure lobby-flow reducer maps server messages and UI events to screen states `naming`, `connecting`, `browsing`, `lobby`, `battle` (reconnecting/battle_over are added in tickets 15 and 17) and projects the view data the DOM renders; it imports only `net` types and content
- [ ] With no saved name the screen is inert except the name chip; saving connects; the chip is editable while browsing and read-only while seated
- [ ] Left rail lists every room live with host name, mode, and filled/needed pips; full or in-battle rooms are dimmed and unjoinable; one "New room" button per mode
- [ ] Seat strip shows occupant, host crown, AI marker, connected state, and ready dot
- [ ] Sticky footer: Leave (back to browsing), Ready/Unready toggle, host-only Start ▶ enabled only when every human seat is filled and ready
- [ ] A lobby refusal shows a ~4 s toast with the server's reason in the footer and changes no other state
- [ ] Konva stage is created once at boot and shown/hidden with `display:none`; the lobby DOM shows whenever the battle doesn't; the first `update` of a new battle resets battle screen, animator, turn deadline, and event log
- [ ] Reloading a tab resumes the session and lands back in the lobby or battle
- [ ] Tests: reducer transitions and every projected field with plain fixtures (no DOM/Konva); `client-bootstrap.test.ts` boots into the lobby with no room URL
- [ ] `pnpm verify` passes
