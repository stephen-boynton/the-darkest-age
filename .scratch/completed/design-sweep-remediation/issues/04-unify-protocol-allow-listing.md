# 04: Unify protocol message parsing under one allow-list policy

**What to build:** `parseClientMsg` in `src/net/protocol.ts` currently enforces two different parsing policies in one function: `session_establish`/`session_resume` allow-list their keys and throw on any unrecognized field, while `join` and `intent` perform no such check, so a client can attach arbitrary extra fields to those two message types and the server silently accepts them. Apply the same allow-list check `parseSessionMsg` already performs to the `join` and `intent` branches, using the field sets each `ClientMsg` variant already declares in its type (`join`: `t`, `roomId`, `mode`, `token`, `credential`; `intent`: `t`, `seq`, `intent`). This is enforcement-only — no field is added to or removed from the wire contract.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] `join` and `intent` message parsing reject any message carrying an unrecognized top-level field, matching `session_establish`/`session_resume`'s existing behavior
- [x] No change to the actual field set of any `ClientMsg` variant
- [x] Test coverage added for `join`/`intent` unknown-field rejection (either alongside the existing indirect coverage in `test/player-session.test.ts`, or a new `test/protocol.test.ts` if direct protocol coverage is currently too sparse to extend)
- [x] `pnpm verify` passes

## Completion

Added `hasOnlyKeys` allow-list checks to the `join` and `intent` branches of `parseClientMsg` in `src/net/protocol.ts`, mirroring the existing `parseSessionMsg` behavior. `join` now rejects unknown fields against `['t', 'roomId', 'mode', 'token', 'credential']`; `intent` rejects unknown fields against `['t', 'seq', 'intent']`. No `ClientMsg` field sets were changed.

Direct protocol coverage was sparse (only indirect session-message coverage existed in `test/player-session.test.ts`), so created `test/protocol.test.ts` with TDD red/green: unknown-field rejection tests for both `join` and `intent`, plus regression-guard tests confirming well-formed messages with only allowed fields still parse. `pnpm exec tsc --noEmit` is clean and the full suite (`pnpm test`, 378 tests) passes with no other breakage.
