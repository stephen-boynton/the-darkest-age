# 05: Client connection diagnostics before room entry

**What to build:** When the multiplayer transport cannot be established, the browser client surfaces a useful, actionable connection state that distinguishes at least: server unavailable, HTTP page unavailable, WebSocket endpoint unavailable, and application-level room/identity rejection. The client sends no room or battle mutations before transport readiness, so endpoint failures leave session and room state untouched and retrying after correcting the address cannot duplicate seats or mutate a battle. Messages are player-readable and do not expose sensitive server internals.

**Blocked by:**
- 04: Client endpoint derivation from browser origin + documented override

**Status:** ready-for-agent

- [x] Client connection state distinguishes server unavailable, HTTP page unavailable, WebSocket endpoint unavailable, and room/identity application rejection.
- [x] Failure messages are actionable for a LAN player without exposing sensitive server internals.
- [x] No room or battle mutations are sent before transport readiness (proven by client tests using socket-like fakes).
- [x] Endpoint failures leave session and room state untouched; retry after correcting the address cannot duplicate seats or mutate a battle.
- [x] Tests use the repository's socket-like fakes and deterministic fixtures; no sleeping, real credentials, real machines, or ephemeral LAN addresses.

## Comments

- Added pure `src/client/connection-diagnostics.ts` (ticket 05): `classifyHttpProbe` turns an HTTP `/health` probe result into `server-unavailable` / `http-page-unavailable` / `ws-endpoint-unavailable`; `describeFailure` renders player-readable, internals-free messages (only the address the player already knows); `classifyEndpointFailure` is the shared seam both clients use (missing/failing probe falls back to ws-endpoint-unavailable).
- `PlayerSessionClient` gained `{ status: 'connection-failed', kind, message }` and an optional `httpProbe`; `BattleClient` gained `{ status: 'unreachable', kind, message }` surfaced once per outage while the backoff reconnect loop keeps running. Application-level join/identity rejection (`identity_error`) is reported with the fourth class, `room-rejected`.
- No mutations before transport readiness: `session_establish` and `join` are only sent from `onopen` (proven by FakeSocket `sent` assertions); endpoint failures leave credential, seat token, and battle state untouched, so retry after correcting the address cannot duplicate seats. `main.ts` keeps the diagnostic visible across reconnect `connecting` states.
- Probes use the injected fetch-like seam with deterministic fixtures in tests — no sleeping, real credentials, real machines, or LAN addresses. `pnpm verify` green (typecheck, lint, 364 tests, builds). Two-axis code review ran; all findings (P2/judgement calls) addressed in the follow-up commit.
