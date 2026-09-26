# 18: Docs and full integrated walk

**What to build:** The docs describe the lobby as the way to play, and the integrated test proves the whole feature end to end. See spec "Docs" and "Testing Decisions" (Integrated).

**Blocked by:** 13, 14, 15, 16, 17

**Status:** ready-for-agent

- [ ] `integrated-runtime.test.ts` walks create → join → pick decks → ready → start → win → return → rematch, plus one abandon, keeping its architectural-boundary and replay checks
- [ ] `SPEC.md`: wire protocol and client connection sections updated (no join/joined/waiting, seat tokens, `?room=&mode=`; lobby messages, `room_state`, `room_list` added)
- [ ] `ARCHITECTURE.md`: net message list, server responsibilities (lobby lifecycle; no reconnect tokens or idle disposal), signals sentence, client file list (merged connection client, lobby-flow reducer, DOM lobby)
- [ ] `README.md` and `docs/lan-playtest.md` describe the lobby flow instead of URL direct-join
- [ ] `CONTEXT.md` and ADR 0001 rechecked against final behaviour
- [ ] `pnpm verify` passes
