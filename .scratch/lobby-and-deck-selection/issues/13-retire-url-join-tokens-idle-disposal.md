# 13: Retire URL join, reconnect tokens, and idle disposal (contract)

**What to build:** The old direct-join path is gone. The lobby is the only way into a battle, the Player session is the only ownership credential, and empty rooms close at once instead of on an idle timer. See spec "Net protocol" (Retired), "Server: room runtime" (Removed), "Server: ownership signals" (Retired), and "Client: one connection" (Removed).

**Blocked by:** 12 (Client lobby screen)

**Status:** ready-for-agent

- [ ] Protocol: `join`, `joined`, `waiting`, and the `join.token` field removed
- [ ] Server: reconnect tokens, the token generator's role in seats, `rejoin`, `validateJoinCredential`, and idle disposal (timer and its session termination) removed
- [ ] Signals: `room_disposed`, `room_seats_released`, `ownership_conflict`, the `handoffs` field, `CLEANUP_HANDOFFS`, and `queue_detach` removed; `onLifecycleEnd` stays
- [ ] Client: `readClientConfig`, `?room=` / `?mode=` params, `TokenStorage` and its key prefix, and the per-room join URL removed; `?server=` still works
- [ ] Tests for all removed behaviour deleted or rewritten
- [ ] `integrated-runtime.test.ts` rewritten to walk create → join → ready → start → win, keeping its architectural-boundary and replay checks
- [ ] `pnpm verify` passes
