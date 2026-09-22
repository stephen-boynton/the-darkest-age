# 05: Client connection diagnostics before room entry

**What to build:** When the multiplayer transport cannot be established, the browser client surfaces a useful, actionable connection state that distinguishes at least: server unavailable, HTTP page unavailable, WebSocket endpoint unavailable, and application-level room/identity rejection. The client sends no room or battle mutations before transport readiness, so endpoint failures leave session and room state untouched and retrying after correcting the address cannot duplicate seats or mutate a battle. Messages are player-readable and do not expose sensitive server internals.

**Blocked by:**
- 04: Client endpoint derivation from browser origin + documented override

**Status:** ready-for-agent

- [ ] Client connection state distinguishes server unavailable, HTTP page unavailable, WebSocket endpoint unavailable, and room/identity application rejection.
- [ ] Failure messages are actionable for a LAN player without exposing sensitive server internals.
- [ ] No room or battle mutations are sent before transport readiness (proven by client tests using socket-like fakes).
- [ ] Endpoint failures leave session and room state untouched; retry after correcting the address cannot duplicate seats or mutate a battle.
- [ ] Tests use the repository's socket-like fakes and deterministic fixtures; no sleeping, real credentials, real machines, or ephemeral LAN addresses.
