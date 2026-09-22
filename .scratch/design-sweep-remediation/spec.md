Status: ready-for-agent

# Design-sweep remediation: shared socket channel, catalog cache injection, protocol allow-listing

Source: [`2026-09-22-src-sweep.md`](../codebase-design-review/2026-09-22-src-sweep.md), findings #1, #2, #3.

## Problem Statement

A full read-through of `src/rules`, `src/session`, `src/server`, `src/client`, `src/content`, and `src/net` found the codebase deep and consistent almost everywhere — except three places where the codebase's own conventions (one clean seam per concern; every effectful collaborator injected; one parsing policy per boundary) are broken:

1. `BattleClient` and `PlayerSessionClient` each independently open a socket, wire `onopen`/`onmessage`/`onclose`, track whether the server has been heard from, classify endpoint failures, and `JSON.parse` incoming messages — about 35 lines of structurally identical code, maintained twice. The duplication has already caused behavioral drift: `BattleClient` auto-reconnects on socket close with capped exponential backoff; `PlayerSessionClient` does not reconnect at all, it simply reports `connection-failed` and stops. Given the server's own reconnect grace window (`reconnectWindowMs`, default 5 minutes, see `CONTEXT.md`'s Player session entry) exists precisely so a dropped connection can resume, a session-socket drop today wastes that window and strands the player in identity setup on a transient blip that a battle-socket drop would have silently recovered from.

2. `content/catalog.ts` holds the only module-level mutable global in the codebase (`let cache`). Every other effectful collaborator in the codebase — clocks, token/credential generators, sockets, storage — is explicitly injected, by the codebase's own convention and its tests. This one global blocks catalog-state isolation between tests running in the same process.

3. `net/protocol.ts`'s `parseClientMsg` enforces two different parsing policies in one function: `session_establish`/`session_resume` messages allow-list their keys and throw on any unrecognized field; `join` and `intent` messages perform no such check, so a client can attach arbitrary extra fields to those two message types and the server silently accepts them.

None of these are urgent bugs today, but each is a small crack in a convention the rest of the codebase holds to consistently, and the first one has already produced an observable behavior asymmetry between the two client entry points.

## Solution

1. Extract the socket-lifecycle dance common to both clients into one new shared seam — a "resilient socket channel" — that owns: opening the socket, wiring the three socket callbacks, tracking whether the server has responded, JSON-parsing incoming frames, running the existing `classifyEndpointFailure` probe on a close before any message was heard, and running reconnect (capped exponential backoff, or none) as a policy the caller supplies. `BattleClient` and `PlayerSessionClient` both become thin callers of this one seam, each supplying only what's actually different about it: the URL, the handshake message it sends on open, how it routes an already-parsed message, and its reconnect policy. `PlayerSessionClient`'s reconnect policy changes from none to the same capped-backoff policy `BattleClient` already uses, so a dropped session socket now retries `session_resume` within the server's reconnect grace window instead of failing immediately.

2. `content/catalog.ts` stops relying on a module-level global. The catalog cache becomes an explicit, resettable piece of state consistent with how every other collaborator in the codebase is handled, with a test-only reset so catalog state cannot leak between tests in the same process. The zero-argument call site contract (`loadContentCatalog()`) is unchanged for all ~15 existing call sites.

3. `net/protocol.ts` applies the same allow-list policy `parseSessionMsg` already uses to `join` and `intent` message parsing, so `parseClientMsg` enforces one consistent parsing policy across every client message kind instead of two.

## User Stories

1. As a player whose WiFi drops mid-session (before joining a room), I want the client to keep retrying the connection with backoff, so that I resume my session automatically instead of being dropped back to identity setup on a transient network blip.
2. As a player whose WiFi drops mid-battle, I want the client to keep retrying the connection with backoff (as it already does today), so that I rejoin my seat without losing my place in the match.
3. As a player, I want a session-socket drop and a battle-socket drop to behave the same way (both retry, both eventually classify and report an unreachable endpoint if retries keep failing), so that my experience doesn't depend on which part of the app happened to be connected when the network hiccuped.
4. As a player, I want an endpoint failure (wrong server address, wrong port, WebSocket-only failure) to be classified and explained identically whether it happens during session establishment or during battle play, so that the error message I see is trustworthy and consistent.
5. As a developer maintaining the client, I want the socket-open/message-route/close/reconnect dance implemented once, so that a change to reconnect timing, failure classification, or message parsing only needs to happen in one place.
6. As a developer maintaining the client, I want `BattleClient` and `PlayerSessionClient` to each declare only what's actually different about their connection (URL, handshake payload, message routing, reconnect policy), so that reading either module tells me its actual distinguishing behavior instead of re-deriving it from 35 lines of socket plumbing.
7. As a developer adding a third socket-driven client in the future (e.g. a lobby or matchmaking client), I want an existing shared channel seam to build on, so that I don't have to choose between duplicating the dance a third time or reverse-engineering it out of the two existing clients.
8. As a developer writing tests for `BattleClient` or `PlayerSessionClient`, I want the shared channel's reconnect/backoff/parse-failure behavior already covered by its own unit tests, so that each client's test file only needs to cover what's unique to that client.
9. As a developer running a channel's reconnect policy, I want the policy to be an explicit parameter (e.g. "no reconnect" vs. "capped exponential backoff with these bounds") rather than a hardcoded behavior baked into the module, so that a client can opt into or out of reconnection without forking the implementation.
10. As a developer working on `BattleClient`, I want its existing "reset backoff and reported-failure state on a confirmed successful message" behavior (today keyed to the `joined` message) to remain expressible through the shared seam, so that a long-lived healthy connection doesn't carry stale backoff state into its next transient failure.
11. As a maintainer reading the codebase's testability conventions, I want `content/catalog.ts` to have no module-level mutable state, so that the one documented exception to "every effectful collaborator is injected" is closed.
12. As a developer writing a test that needs a fresh content catalog (e.g. testing catalog validation failure paths without cross-contaminating other tests' catalogs), I want an explicit reset hook, so that I don't have to worry about cache state leaking in from a test that ran earlier in the same process.
13. As a developer calling `loadContentCatalog()` from server startup, client bootstrap, or a test file, I want the existing zero-argument call to keep working unchanged, so that this fix doesn't force an update across ~15 existing call sites for a benefit only tests need.
14. As a security-conscious reviewer of the wire protocol, I want every client message kind parsed under the same allow-list policy, so that I don't have to reason about which message kinds silently accept unrecognized fields and which don't.
15. As a developer extending the protocol with a new message kind or a new field, I want one documented parsing policy to follow, so that I don't have to guess whether the new kind should allow-list its keys based on what kind of message it happens to be.
16. As a developer debugging an unexpected extra field arriving in a `join` or `intent` message, I want that field rejected with a clear parse error at the protocol boundary, rather than silently ignored, so that the failure surfaces at the boundary instead of somewhere deeper in room or session logic.
17. As a maintainer running `pnpm verify` before a change lands, I want all three fixes covered by the existing verification pipeline (type checks, tests, content validation), so that a regression in any of them fails the build the same way any other regression would.

## Implementation Decisions

### Shared socket channel (finding #1)

- New module in `src/client/` (alongside `connection-diagnostics.ts`, which it depends on) providing the shared "resilient socket channel" seam. It owns: constructing the socket via the existing `ClientSocketFactory`/`ClientSocket` interfaces, wiring `onopen`/`onmessage`/`onclose`, tracking whether any message has been heard from the server on the current socket, `JSON.parse`-ing incoming frames with a single try/catch, invoking `classifyEndpointFailure` on a close that occurred before any message was heard (deduping to one report per outage, as `BattleClient` does today via `reportedFailure`), and running the reconnect policy.
- Reconnect policy is a parameter with (at least) two variants: no reconnect, and capped exponential backoff with a base delay and max delay (the existing `RECONNECT_BASE_MS` / `RECONNECT_MAX_MS` values move here as `BattleClient`'s policy configuration, and become `PlayerSessionClient`'s policy too).
- The channel exposes a way for the caller to signal "this connection is now confirmed healthy" (equivalent to today's `BattleClient` behavior on `joined`: reset backoff attempt count and the reported-failure flag) — this stays a call the client makes upon recognizing its own success signal, not something the channel infers from message content, since only the caller knows which message means "confirmed."
- The channel's `onopen` behavior (what handshake message to send) and its message-routing behavior (what to do with a successfully parsed `ServerMsg`) stay caller-supplied callbacks — these are the two things that are genuinely different between `BattleClient` (per-room `join` URL and handshake, `joined`/`waiting`/`update`/`rejected`/`error`/`identity_error` routing into `BattleClientState`) and `PlayerSessionClient` (fixed server URL, `session_establish`/`session_resume` handshake, `session_established`/`session_resumed`/`identity_error`/`error` routing into `PlayerSessionState`).
- `stop()` semantics (set a stopped flag, close the socket, suppress any further reconnect or failure reporting) move into the shared channel; both clients' public `stop()` methods delegate to it.
- `PlayerSessionClient` switches its reconnect policy from none to the same capped-backoff policy `BattleClient` uses. On each reconnect attempt it re-sends whichever handshake is appropriate for its current state (`session_resume` with the retained credential if one exists, `session_establish` otherwise) — this is already what its `onopen` callback does today based on `this.credential`, so no new state is needed, only the retry loop around it.
- `BattleClient` and `PlayerSessionClient` keep their own public interfaces (`BattleClientOptions`, `PlayerSessionClientOptions`, `connect()`/`stop()`/`establish()`/state types) unchanged; only their internals become thin callers of the shared channel. No consumer of either client (battle screen, main bootstrap) needs to change.

### Catalog cache injection (finding #2)

- `content/catalog.ts` drops the module-level `let cache` global. `loadContentCatalog()` keeps its existing zero-argument signature and behavior for all current call sites (server startup, client bootstrap, `content/data/cards.ts`, and every test file listed above).
- A test-only reset export is added (e.g. `resetContentCatalogForTests()`) that clears the cached catalog so a test can force the next `loadContentCatalog()` call to re-validate from scratch, without affecting any production call site.
- No call site outside of tests needs to change.

### Protocol allow-listing (finding #3)

- `parseClientMsg` in `src/net/protocol.ts` applies the same `hasOnlyKeys` allow-list check `parseSessionMsg` already performs to the `join` and `intent` branches, rejecting any client message with an unrecognized top-level field with a parse error, consistent with how `session_establish`/`session_resume` already behave.
- The allow-listed key sets are the fields each `ClientMsg` variant already declares in its type (`join`: `t`, `roomId`, `mode`, `token`, `credential`; `intent`: `t`, `seq`, `intent`) — no new fields are introduced or removed from the wire contract, only enforcement of the existing shape.

## Testing Decisions

A good test here exercises externally observable behavior — socket messages sent/received, resulting client state, or thrown/rejected parse errors — never internal call counts or private fields. This matches how `test/player-session-client.test.ts` and `test/battle-client.test.ts` are already written (a `FakeSocket` implementing `ClientSocket`, a `states`-array + `waitFor(predicate)` harness observing `onStateChange`), and how `test/client-connection-diagnostics.test.ts` tests the pure classification functions directly with fixture inputs — no network, no real timers.

- **New shared channel module**: gets its own test file following the same `FakeSocket` + `waitFor` harness pattern, covering in isolation: reconnect-policy variants (none vs. backoff, including the capped-doubling schedule and reset-on-healthy-signal), the single-report-per-outage dedup on close-before-heard, and parse-failure handling on an unparseable frame. This is genuinely new coverage the two client test files currently each partially duplicate.
- **`BattleClient` / `PlayerSessionClient`**: their existing test files stay, but shrink to cover only what's unique to each client now that the shared channel absorbs the common plumbing — `BattleClient`'s per-room join handshake and `joined`/`waiting`/`update`/`rejected`/`error`/`identity_error` state routing; `PlayerSessionClient`'s `session_establish`/`session_resume` handshake selection and `established`/`identity-error`/`connection-failed` state routing, plus its new reconnect-after-close behavior (previously untested since it didn't exist) using a case shaped like `battle-client.test.ts`'s existing reconnect-after-close test.
- **`content/catalog.ts`**: extend `test/content.test.ts` with a case that calls `resetContentCatalogForTests()` between two `loadContentCatalog()` calls and asserts the second call re-validates rather than returning the same cached reference — prior art is the existing pure-validation tests already in that file (`validateContent` called directly with fixture `RawContent`).
- **`net/protocol.ts`**: no dedicated protocol test file exists today; `parseClientMsg`/`parseSessionMsg` behavior is currently exercised indirectly through `test/player-session.test.ts`. Add allow-list-rejection cases for `join` and `intent` messages carrying an unrecognized extra field to wherever the equivalent `session_establish`/`session_resume` allow-list rejection is already tested (or a new `test/protocol.test.ts` if that existing coverage is itself sparse) — mirroring the existing `session_establish`/`session_resume` unknown-field rejection cases already implied by `parseSessionMsg`.
- `pnpm verify` (ADR 0004's single supported check command) remains the gate for all three changes — no new check command is introduced.

## Out of Scope

- Findings #4 (the `battle.ts` empty-starting-hand aside) and #5 (`card-editor` — no smells found) from the source review. Both are explicitly non-findings or unrelated to this remediation.
- Any change to the wire contract's actual field set for `join`/`intent`/session messages — finding #3's fix is enforcement-only, not a schema change.
- Any change to the server's reconnect-grace-window duration, session lifecycle, or ownership-signal behavior (`src/server/player-sessions.ts`) — this spec only changes how the *client* reacts to a socket close, not any server-side session/room logic.
- A lobby, matchmaking, or other future socket-driven client — story #7 notes the new seam should make one easier to add later, but building one is not part of this spec.
- Persisting the `PlayerSessionClient` credential to web storage — it remains in-memory only for the current client lifetime, unchanged from today.

## Further Notes

- This spec bundles three independent findings from the same source review into one ticket set because they were surfaced together and are each small; they can be split into separate implementation tickets (one per finding) if that proves easier to land and review incrementally — nothing in the three implementation decisions above depends on the others.
- No ADR in `docs/adr/` covers client transport, catalog caching, or protocol parsing, so none of the three changes contradict existing architectural decisions. If the shared socket-channel seam proves reusable beyond these two clients, it may be worth an ADR of its own once a third consumer exists — not needed for this spec.
- The reconnect-asymmetry fix (`PlayerSessionClient` gaining backoff-based reconnect) is a small behavior change, not pure refactor — confirmed in scope during spec drafting given the server's existing reconnect grace window was clearly built to support exactly this case.
