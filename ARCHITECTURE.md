# The Darkest Age Architecture

## Purpose

This document describes the initial infrastructure for The Darkest Age multiplayer TypeScript game. It is based on `SPEC.md`, the Core Rules Engine epic, and the Combat Systems epic.

The architecture preserves the four-layer structure from the reference implementation while adding explicit networking infrastructure:

```text
Content  -> Rules  -> Session  -> Transport/Server
    \         \         \
     \         \         -> Net protocol
      \         \         -> Client presentation
```

The client receives authoritative views from the server. It does not call `resolve()` and does not simulate the battle locally.

## Layers

### Content

Location: `src/content/`

Content contains static, shared game data:

- Card definitions and effects
- Mode specifications
- Deck identifiers
- Content validation

Content is designed to load and validate data once at startup. Cards are represented by `CardDefinition` values and indexed by ID for efficient lookup.

Current files:

- `src/content/data/cards.json`
- `src/content/data/decks.json`
- `src/content/data/cards.ts` (re-exports the validated catalog)
- `src/content/modes.ts`
- `src/content/catalog.ts`
- `src/content/art.ts` (pure art-family identifier contract — ADR 0002)
- `src/server/art-serving.ts` (asset-serving boundary: shared node serving and build packaging — ADR 0003)

### Rules

Location: `src/rules/`

Rules is the pure, deterministic battle engine. It must remain independent of sockets, timers, filesystem access, and browser APIs.

The primary seam is:

```ts
resolve(
  state: BattleState,
  intent: Intent | null,
  cards: ReadonlyMap<string, CardDefinition>
): { state: BattleState; events: BattleEvent[] }
```

The rules implementation clones state at the seam and returns a new state plus events. Callers never observe mutations to their input state.

Rules currently defines:

- `BattleState`
- `Combatant`
- `Intent`
- `BattleEvent`
- `SynergySlot`
- Card and effect types
- Phase, mode, controller, and rejection types
- Seeded mulberry32-style RNG
- Fisher-Yates shuffle
- Initial card validation
- Initial action resolution and turn advancement
- Seeded battle construction from mode specifications
- Per-card valid-action discovery (shared by human validation and the AI policy)
- The deterministic enemy AI policy (`chooseEnemyIntent`)

Current files:

- `src/rules/types.ts`
- `src/rules/rng.ts`
- `src/rules/content.ts`
- `src/rules/resolve.ts`
- `src/rules/battle.ts`
- `src/rules/valid-actions.ts`
- `src/rules/enemy-policy.ts`
- `src/rules/index.ts`

Rules must not use `Math.random`, wall-clock time, or timers. Randomness must come from `BattleState.rngState` and deterministic helpers.

### Session

Location: `src/session/`

Session is a pure orchestration module around the rules seam. It is responsible for player-facing battle flow, not network transport.

`BattleSession` currently provides:

- Immutable state reads
- Intent validation
- Intent history for replay
- Rules advancement through `resolve()`
- Valid-action discovery
- Opening events
- AI turns (chosen intents fed back through `submitIntent`)

The session is the intended future home for:

- Automatic phase advancement
- Turn-loop guards
- Battle completion handling
- Per-seat battle views
- Event redaction
- Replay construction

Current files:

- `src/session/battle-session.ts`
- `src/session/replay.ts`
- `src/session/index.ts`

### Net

Location: `src/net/`

Net contains shared wire-level types and runtime parsing. It is usable by both the server and browser client but must not contain room state or battle rules.

The initial protocol defines:

- `ClientMsg`
- `ServerMsg`
- Join messages
- Intent messages
- Joined, waiting, update, rejection, and error messages
- Room ID validation
- Runtime inbound message validation

Current file:

- `src/net/protocol.ts`

Inbound WebSocket payloads are limited to 4 KB by the server bootstrap.

### Server / Transport

Location: `src/server/`

The server is the authoritative runtime. It owns sockets, rooms, seats, timers, reconnect tokens, and message delivery. It must call the Session module rather than calling Rules directly.

Player identity is server-owned: `src/server/player-sessions.ts` issues an opaque `playerId` plus a separate opaque session credential (`session_establish`/`session_resume`, `identity_error` failures). Room entry validates the session credential before any mutation, and each seat's ownership is bound to the session's `playerId`; the room reconnect token plus the owning credential together authorize a rebind, so the session and the room cannot disagree about seat ownership. Sessions and seat ownership are process-local: a server restart loses them (ended sessions surface as explicit `identity_error` reasons and the client recovers by establishing a new session) — there is no durability or cross-process recovery. Ownership transitions emit safe structured signals (`OwnershipSignal` via the `onSignal` seam): outcome metadata only, never credentials, presentation data, or another player's ownership details.

The current bootstrap provides:

- Node HTTP server
- WebSocket server
- Endpoint configuration seam (`src/server/endpoint-config.ts`): one pure, injectable resolver turning environment/CLI-style input into the effective LAN endpoint contract (bind host, port, protocol, browser origin, WebSocket endpoint). Precedence is documented and deterministic: `TDA_WS_URL` (explicit ws endpoint override) > `TDA_CLIENT_ORIGIN` (split-deployment browser origin override) > `TDA_BIND_HOST` (explicit bind host) > `TDA_LOOPBACK_ONLY=1` (loopback bind `127.0.0.1`) > `TDA_PORT`/`PORT` > defaults. Defaults: bind `0.0.0.0` (LAN-capable), port `8787`, plain `http` development contract, ws endpoint at `/ws`. Invalid ports, malformed hosts/origins/ws endpoints, ws-port disagreement, and protocol mismatches (`ws://` against an https page, `wss://` against plain http) fail with actionable `EndpointConfigError` messages before any listener opens. Startup diagnostics (ticket 03) report the effective bind, not merely the requested value.
- Startup diagnostics seam (`src/server/startup-diagnostics.ts`, ticket 03): a concise structured banner reporting the effective listening address and port, the browser URL, the WebSocket endpoint, an explicit loopback-only vs LAN-accessible statement, and the development-only limitations banner (process-local sessions, restart loses ownership, no TLS/auth/persistence/scaling promises). Every startup failure is formatted by `formatStartupFailure` with actionable guidance — invalid configuration values before any listener opens; occupied ports (`EADDRINUSE`) point at stopping the conflicting process or choosing another port (`TDA_PORT`/`PORT`); runtime initialization failures keep the listener up and point at `GET /health` plus a restart. Diagnostics carry outcome metadata only — never credentials, tokens, hidden battle data, or other secrets.
- Dev-server bootstrap (`src/server/bootstrap.ts`, ticket 03): `startDevServer(deps)` wires the endpoint, health, diagnostics, and runtime seams together with every effectful collaborator injected (listener factory, ws transport factory, runtime factory, output/exit sinks), so tests exercise listener/server behavior without binding real interfaces or reading machine network state. LAN advertise discovery (`pickLanAdvertiseHost`) injects the machine's LAN address into the advertised browser/ws URLs (falling back to the bind host) while the effective bind stays the configured host. `src/server/index.ts` stays a thin entrypoint. The health/readiness seam (`src/server/health.ts`, ticket 02) serves `GET /health` and `GET /healthz` (HEAD also accepted) with a stable JSON shape — `{ service, ready, endpoint?, reason? }` — at content type `application/json; charset=utf-8`; ready is HTTP 200, not-ready is HTTP 503 with a `reason`. The body carries the effective development contract metadata from the endpoint-config seam only; it never exposes room contents, player identity, credentials, reconnect tokens, battle views, seeds, deck order, or hidden information, so the response is safe to view on a shared LAN.
- `PORT` environment variable support, defaulting to `8787`
- 4 KB WebSocket payload limit

Current files:

- `src/server/index.ts` — thin entrypoint supplying real collaborators
- `src/server/endpoint-config.ts` — pure endpoint configuration seam (LAN playtest ticket 01)
- `src/server/health.ts` — pure health/readiness response construction and request routing (LAN playtest ticket 02)
- `src/server/startup-diagnostics.ts` — pure startup diagnostics seam (LAN playtest ticket 03)
- `src/server/bootstrap.ts` — dev-server bootstrap with injected listener/server factories (LAN playtest ticket 03)

The following server infrastructure remains to be implemented:

- Room collection keyed by room ID
- Seat assignment
- Reconnect tokens
- Socket replacement on reconnect
- Five-minute disconnected-room disposal
- Per-seat view generation
- Event redaction
- Turn timers keyed by `turnNumber:activeIndex`
- Update acknowledgements and monotonic sequence handling

### Client / Presentation

Location: `src/client/`

The browser client is presentation-only. It renders server-provided views and events and sends intents over the wire.

The current client bootstrap creates the full-window Konva battle stage and drives the battle screen onto it: the turn header, combatant panels, center play area, synergy strip, hand, and chrome (end turn, event log, battle-over note) are all canvas, as are the aim line and drag-to-play. The page's only other element is the connection-status line, a plain DOM overlay.

Current files:

- `src/client/main.ts`
- `src/client/battle-client.ts` — WebSocket client (ticket 04): connection, reconnect backoff, seat-token handling, and the intent loop over injected collaborators
- `src/client/connection-diagnostics.ts` — connection diagnostics (ticket 05): pure classification of transport failures into server-unavailable / http-page-unavailable / ws-endpoint-unavailable / room-rejected via the injected HTTP health probe, with player-readable internals-free messages
- `src/client/event-batch-animator.ts` — event-batch animator (ticket 05): pure presentation sequencing of authoritative update batches — ordered event playback with fixed injectable timing, delayed view commits, and input locking; playback exposure feeds logs/feedback without mutating battle state
- `src/client/battle-screen.ts` — battle screen presentation (ticket 06): drives the view-model, draws the turn header, combatant panels, damage/effect floats, the center play area (redrawn as each `CardPlayed` event plays, not only on commit), the synergy strip, and the hand (per-row play/stage controls, disabled when unplayable, locked, or targeting) through the injected `BattleStage` port, whose panel clicks choose or cancel targets and whose hand input drives card selection, hover, and drag-to-play (a drop on a panel or the synergy strip submits the play it resolves to; anything else returns the card), plus the aim line from the selected or dragged card to its snapped target, following the drop target the stage reports under the pointer, plus the chrome: the end-turn control (enabled only when the turn can be ended and nothing blocks input, and disabled again once clicked until the next commit), the event log (the 50 most recent entries), and one notice (the battle-over note); owns no DOM; every intent leaves through one callback and all input (clicks, end turn, hovering) is ignored while the animator holds the presentation lock, with the hand drawn locked
- `src/client/battle-stage.ts` — Konva `BattleStage` (battle-screen-konva-rendering epic): one `Konva.Stage` scaled to fit the window and refitted on resize, a backdrop layer, one layer per region, a chrome layer, and a drag layer on top; draws the turn header, enemy-row and own-cluster panels (HP and energy as values and bars whose fill tweens from the last drawn value by combatant id, block, statuses, deck/discard), floats that rise and fade while their panel flashes (and shakes on damage) within the per-event window, the center play area (one slot per combatant index with its name, last played card's art via `konva-card-art.ts` and name; dashed placeholder until it plays), the synergy strip (staged slots tinted by colour with owner, card, colour, and expiry turn; empty slots as dashed placeholders), the hand along the bottom edge (art, name, summary, both row controls with costs; selected card raised, hovered card highlighted; the whole hand dimmed while locked, and kept clear of the chrome corners), and the chrome (end-turn control bottom-right, drawn disabled when not enabled; event log bottom-left showing the most recent entries that fit; the notice across the center play area); draws the aim arrow and lifts a dragged drag-eligible card (scale and shadow; an invalid drop tweens it back to its slot); reports the combatant panel a click hit, end-turn clicks, hand row clicks, pointer enter/leave, drags and drops, and the drop target under the pointer; deliberately not unit-tested (ADR 0005)
- `src/client/stage-layout.ts` — battle stage geometry: the fixed logical resolution, the uniform letterboxed fit to a window, region rects top to bottom, combatant panel slot rects, synergy slot rects (narrowing evenly when too many), and hand card rects (overlapping evenly when the hand is too wide)
- `src/client/battle-view-model.ts` — battle screen view-model (battle-screen-view-model epic): pure plain-data projection of `BattleView` into turn state (header text, end-turn availability) and per-combatant panel data split into the enemy row and own-status + ally cluster regions, the synergy strip (per slot: empty, or owner, card, colour, and expiry turn, resolved against the injected card catalog), the last played card per combatant folded from played `CardPlayed` events and the center play slots built from it (one per combatant index, dead or alive: empty, or the card's definition and name), plus the hand (per card: definition, effect summary, per-row cost, playability, and disabled reason from the server's valid actions, and hover/selected flags from the pure `HandInteraction` transitions the renderer drives), and targeting mode as pure `TargetingState` transitions (selecting a card row submits directly with at most one valid target or enters targeting with several; choosing a valid target submits and exits, anything else cancels), drag-to-play (drag eligibility, `DropTarget` panel or synergy strip, `validDropTargets` and the play `resolveCardDrop` submits, drag start cancelling targeting), the aim line's `snapAimTarget` (hovered valid target, else the first), and per played event the visual-effect requests it triggers (its event log entry, then a damage float of the unblocked amount or 'blocked', or a `+amount` effect float, addressed to the target's panel index and region); the Konva renderer only maps it onto nodes
- `src/client/card-art.ts` — card-art presentation seam (ticket 05): pure resolution of server-provided card metadata to art URLs via the shared `src/content/art.ts` contract; unusable metadata degrades to the card-back fallback
- `src/client/card-image.ts` — card art loading (battle-screen-konva-rendering ticket 03): resolves metadata with `card-art.ts`, loads an `HTMLImageElement`, and hands it over only once loaded; unusable metadata loads the card back from the start, and a failed authored URL degrades to the card back exactly once before hand-over
- `src/client/konva-card-art.ts` — Konva card-art nodes for the hand and center play area: a placeholder group that gains a `Konva.Image` once `card-image.ts` hands over a loaded image; loads are shared per art URL so redraws neither reload nor re-degrade; not unit-tested (ADR 0005)

The seam never calls the rules resolver, reads no filesystem, and invents no card definitions in the browser.

## Core Domain Seams

### Rules seam

`resolve()` is the only rules entry point used by Session. This keeps mutation, phase transitions, effect execution, and event generation localized inside Rules.

### Session seam

`BattleSession.submitIntent()` is the only operation required by a caller to submit a human intent. Validation failures return a rejection without changing state.

### Protocol seam

`parseClientMsg()` is the only entry point for converting unknown inbound JSON into a trusted client message. Invalid messages must produce an error without changing room or battle state.

### Room seam

The future `Room` module will translate protocol messages into Session operations and Session results into per-seat protocol updates. It should not implement card rules.

## Determinism and Replay

A replay is defined by:

1. Initial mode/specification
2. Initial battle seed
3. Human intent log

AI decisions must be derived entirely from deterministic state. The same seed and human intent log must produce byte-identical state and event sequences.

The session stores human intents in `intentLog`. The seed is stored in `BattleState.rngState` during rules execution and should also be retained by the eventual room/replay infrastructure.

## Testing Strategy

Tests cross module interfaces rather than reaching into implementations.

Current tests are in `test/` (Node test runner) and cover, among others:

- `test/art-catalog.test.ts` — art-family identifier contract (ADR 0002)
- `test/art-serving.test.ts` — asset-serving boundary: path-safety, not-found behaviour, duplicate resolution, dev/prod parity (ADR 0003)
- `test/endpoint-config.test.ts` — pure endpoint configuration seam: defaults, explicit LAN host/port, loopback override, split client/server override, malformed values, invalid ports, protocol mismatch (LAN playtest ticket 01)
- `test/health.test.ts` — health/readiness seam: request routing, ready/not-ready shapes, 200/503 status and content type, safe fields only, and absence of room/session/battle data (LAN playtest ticket 02)
- `test/startup-diagnostics.test.ts` — startup diagnostics seam: banner contents (effective address/port, browser URL, ws endpoint, loopback vs LAN distinction, limitations), secrets absence, actionable failure formatting for config/bind/runtime kinds (LAN playtest ticket 03)
- `test/bootstrap.test.ts` — dev-server bootstrap with injected listener/server factories: structured startup output, loopback distinction, non-successful startup on invalid config (no listener) and occupied port, runtime failure keeps listener serving /health 503, ready after successful init, 1013 refusal while not ready, LAN advertise discovery (LAN playtest ticket 03)
- `test/card-art.test.ts` — client art-resolution seam: server metadata → contract URLs, card-back fallbacks (ticket 05)
- `test/card-image.test.ts` — card art loading under jsdom: authored face URL, card back from the start without metadata, one-shot degrade to the card back on a load failure, no retry when the card back fails (battle-screen-konva-rendering ticket 03)
- `test/battle-view-model.test.ts` — battle screen view-model on plain data, importing nothing from the battle screen: turn state and end-turn availability, combatant panels/regions, synergy strip, last-played-card tracking and center play slots, and hand cards (costs, playability, disabled reasons, hover/selection transitions), targeting transitions (enter, direct submit, valid/invalid target), drag eligibility, valid drops and drop resolution (panel, untargeted own panel, synergy strip, invalid), aim-line snapping, and emitted visual-effect requests (log entries; full, partially blocked, and fully blocked damage floats; effect floats); shared view fixtures live in `test/battle-view-fixtures.ts`
- `test/battle-screen.test.ts` — battle screen wiring against a fake `BattleStage`, no DOM: turn header, panels, center play area, synergy strip, and hand drawn on the stage, center play slots redrawn as `CardPlayed` events play, header ticking, hand row play (single-target submit, multi-target targeting, unplayable ignored) and hover, the aim line (click targeting and drag, snapping, fallback, clearing) and battle-over notice, stage click-to-target and click-to-cancel, drag-to-play on panels and the synergy strip, end-turn enablement and intent, event log with its 50-entry cap, stage floats cleared on commit, animation locking (ticket 06)
- `test/dev-scripts.test.ts` — pins the documented `pnpm dev:lan` script shape: server + LAN-exposed dev client (LAN playtest ticket 07)
- `test/integration-round-trip.test.ts` — repository-level integration proof (ADR 0004): editor save → validated catalog → mode-spec deck resolution → rules engine play, plus the client art reference against real `src/art/` files and the editor-only dependency bundle boundary

- Seeded RNG repeatability
- Seeded shuffle repeatability
- Rejection without state mutation
- Rules immutability at the Session seam

Required future test groups include:

- Status ticking and clamping
- Block-before-health damage
- Strength and frail modifiers
- Synergy staging, replacement, expiry, and fizzle
- Team-scoped and globally-scoped combos
- Cooperative shielding and healing
- EnemyPolicy pass ordering
- Simultaneous death
- Replay equivalence
- Per-seat event redaction
- Protocol parsing and payload limits
- Room seat assignment and reconnect behavior
- Turn timer behavior

## Tooling

Project commands:

```bash
pnpm install                      # install root dependencies
(cd src/card-editor && npm install)  # install editor dependencies

pnpm verify                       # the single supported check (ADR 0004):
                                  # root + editor type checks, lint, tests,
                                  # content validation, asset checks, and
                                  # production builds

pnpm build                        # TypeScript type-check (root)
pnpm build:client                 # production Vite build of the game client
pnpm test                         # node:test through tsx (includes content
                                  # validation and asset checks)
pnpm lint                         # ESLint
pnpm dev                          # dev server + dev client together
pnpm dev:server                   # Start the WebSocket server
pnpm dev:client                   # Start the Vite client
pnpm dev:lan                      # LAN playtest stack: server + LAN-exposed
                                  # client (see docs/lan-playtest.md)
```

The card editor (see `src/card-editor/README.md`) is developed from its own
directory with `npm run dev` and verified as part of `pnpm verify`.

Project configuration:

- `package.json`: scripts and dependencies
- `tsconfig.json`: strict TypeScript configuration
- `eslint.config.js`: lint configuration and deterministic-code restrictions
- `index.html`: Vite browser entry point

## Import Direction

Imports should point downward only:

```text
Client -> Net -> Session -> Rules -> Content
Server -> Net -> Session -> Rules -> Content
```

In particular:

- Rules must not import Session, Net, Server, or Client.
- Session must not import Net, Server, or Client.
- Content must not import Rules or higher layers.
- Client may import Net types and Content card data for rendering, but never invokes `resolve()`.
- Server owns transport concerns and delegates battle behavior to Session.
- Nothing in the game imports editor-only code (`src/card-editor/`), Svelte,
  or Vite; the editor reaches the game only through the canonical data files
  and the shared contract modules it re-implements against (ADR 0001–0003).
  This boundary is pinned by `test/integration-round-trip.test.ts` (ADR 0004).

The lint configuration and directory discipline should be extended with an explicit import-direction rule before the first production release.

## Implementation Status

The repository currently contains the architectural foundation and minimal working seams. The complete game described in `SPEC.md` is not yet implemented.

Implemented foundation:

- Strict TypeScript project
- Deterministic RNG and shuffle
- Core domain types
- Pure rules entry point
- Content validation
- Mode tables
- Session validation and intent logging
- Protocol types and parser
- Server and browser bootstraps
- Initial tests and linting
