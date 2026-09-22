# 01: Extract shared socket channel, migrate BattleClient onto it

**What to build:** A new shared "resilient socket channel" seam in `src/client/` that owns everything currently duplicated between `BattleClient` and `PlayerSessionClient`: opening the socket via the existing `ClientSocketFactory`/`ClientSocket` interfaces, wiring `onopen`/`onmessage`/`onclose`, tracking whether the server has responded on the current socket, JSON-parsing incoming frames behind a single try/catch, running `classifyEndpointFailure` on a close that happened before any message was heard (deduped to one report per outage), and running a reconnect policy supplied by the caller (at minimum: no reconnect, and capped exponential backoff with a base/max delay). The channel exposes a caller-driven "connection is now confirmed healthy" signal (resets backoff and reported-failure state) rather than inferring health from message content, since only the caller knows which message means success.

Rewire `BattleClient` to be a thin caller of this channel, supplying only what's genuinely different about it: the per-room join URL/handshake, routing of a parsed `ServerMsg` into `BattleClientState`, and its existing capped-backoff reconnect policy (the `RECONNECT_BASE_MS`/`RECONNECT_MAX_MS` values move into the channel as `BattleClient`'s policy configuration). `BattleClient`'s public interface (`BattleClientOptions`, `connect()`/`stop()`, state types) stays unchanged — no consumer (battle screen, bootstrap) needs to change. This ticket is a pure refactor: `BattleClient`'s observable behavior does not change.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] New shared channel module exists in `src/client/`, alongside `connection-diagnostics.ts`
- [x] Channel owns: socket open/callback wiring, heard-from-server tracking, JSON parse with single try/catch, `classifyEndpointFailure` on close-before-heard with single-report-per-outage dedup, and a pluggable reconnect policy (none / capped backoff)
- [x] Channel exposes a way for the caller to signal "confirmed healthy" that resets backoff attempt count and reported-failure state
- [x] `BattleClient` is rewired onto the shared channel; its `onopen` handshake and message-routing stay as caller-supplied callbacks
- [x] `BattleClient`'s public interface and behavior are unchanged — existing `test/battle-client.test.ts` passes without modification
- [x] New dedicated test file for the shared channel (same `FakeSocket` + `waitFor` harness pattern as the existing client tests) covers: reconnect-policy variants including the capped-doubling schedule and reset-on-healthy-signal, single-report-per-outage dedup on close-before-heard, and parse-failure handling on an unparseable frame
- [ ] `pnpm verify` passes (blocked — see Completion note)

## Completion

Added `src/client/socket-channel.ts` exporting `SocketChannel<TMsg>` (socket
lifecycle, heard-from-server tracking, single-try/catch JSON parsing,
close-before-heard `classifyEndpointFailure` reporting deduped per outage,
and `confirmHealthy()`), plus `ReconnectPolicy` with `noReconnectPolicy()`
and `cappedBackoffPolicy(baseMs, maxMs)`. `ClientSocket`/`ClientSocketFactory`/
`ClientClock` moved here too and are re-exported from `battle-client.ts` so
`main.ts` and `player-session-client.ts` need no changes.

`BattleClient` is now a thin caller: it owns only the join handshake,
`ServerMsg` routing, and calls `channel.confirmHealthy()` on `joined`. Its
public interface is unchanged and `test/battle-client.test.ts` passes
byte-for-byte unmodified. New `test/socket-channel.test.ts` (11 tests) covers
open/message wiring, parse-failure routing, `noReconnectPolicy`, capped
backoff doubling/clamping, `confirmHealthy` resetting backoff, close-before-
heard failure reporting deduped per outage (re-armed by `confirmHealthy`),
no report when a message was heard first, and `stop()` suppression.

`pnpm exec tsc --noEmit` and `pnpm exec eslint` are clean on all touched
files. `pnpm exec tsx --test test/battle-client.test.ts test/socket-channel.test.ts`
— 26/26 pass. Did not run the full `pnpm verify`: the working tree already
had unrelated uncommitted changes from a separate, paused task (modified
`src/rules/*`, `src/content/catalog.ts`, `src/net/protocol.ts`, and several
test files, plus an untracked `test/protocol.test.ts`) present before this
ticket started, which fail independently of this change (confirmed by
running the pre-existing failing tests against `git stash`). `player-session-client.ts` was not touched (ticket 02's job).

## Comments

Code review (Standards + Spec axes) found a latent bug: `SocketChannel.connect()` never cancelled a pending reconnect timer, so calling `connect()`/`establish()` while a reconnect backoff was already scheduled could open a second, redundant socket when the stale timer later fired. Dormant here (`BattleClient.connect()` is only called once), live in ticket 02 (`PlayerSessionClient.establish()` is a re-invocable reset entry point). Fixed with a generation counter (`openId`) so a superseded reconnect timer no-ops instead of opening a duplicate socket; covered by a new regression test in `test/socket-channel.test.ts`. Also deduplicated the `RECONNECT_BASE_MS`/`RECONNECT_MAX_MS` literals (previously redeclared identically in both `battle-client.ts` and `player-session-client.ts`) into exported `DEFAULT_RECONNECT_BASE_MS`/`DEFAULT_RECONNECT_MAX_MS` constants in `socket-channel.ts`.
