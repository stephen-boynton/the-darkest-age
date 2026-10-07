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
  cards: ReadonlyMap<string, CardDefinition>,
  config?: RulesConfig,
  behaviours?: StatusBehaviours // status behaviour table; defaults to the shipped STATUS_BEHAVIOURS
): { state: BattleState; events: BattleEvent[] }
```

The rules implementation clones state at the seam and returns a new state plus events. Callers never observe mutations to their input state.

Rules currently defines:

- `BattleState`
- `Combatant`
- `Intent`
- `BattleEvent`
- `ComboSlot`
- Card and effect types
- Phase, mode, controller, and rejection types
- Seeded mulberry32-style RNG
- Fisher-Yates shuffle
- Initial card validation
- Initial action resolution and turn advancement
- The turn lifecycle: turn change runs as named phases in `resolve.ts`, each an ordered list of synchronous steps — turn end (outgoing combatant: `onTurnEnd` status hooks), turn boundary (combo slot expiry, playing each expired slot's card's action; a battle it decides ends there), then, when the round wraps at the end of this round's initiative order, the next round's initiative roll and its `InitiativeRolled` event, the `TurnStarted` event, turn start (incoming combatant: refill energy, reset block, move `defended` into `defendedLastTurn`, `onTurnStart` status hooks, count down statuses, deal a hand if empty; a combatant who dies here skips the rest, and unless the battle is over their turn passes straight on to the next living entry in the initiative order), then combo fizzle and the battle-completion check. A new turn-boundary behaviour is one step in one list
- The status behaviour table (`statuses.ts`): each status kind maps to optional `onTurnStart`, `onTurnEnd`, `modifyOutgoingDamage` and `modifyBlockGain` hooks. Poison, strength and frail are defined only there; behaviour lives in code, never in state, which holds only `{ amount, duration }` plus an optional `source` (the seat index of the applier; Taunt only). `resolve` takes the table as an optional last argument, defaulting to the shipped one
- Seeded battle construction from mode specifications, rolling round 1 after the deck shuffles under the battle's opening (`RulesConfig.opening`, ADR 0013: a plain initiative roll, a team first, or a surprise round), so the order's first entry takes the first turn and the opening draw
- Initiative (`initiative.ts`, ADR 0008): `rollInitiative(state) → { entries, rngState }`, a pure d20 + `initiativeBonus` roll for every living combatant, sorted by total, then bonus, then an RNG tiebreak; the order is stored in `BattleState.initiative` and re-rolled every round, and turn change walks it instead of seat order; `applyOpening` shapes round 1 only (ADR 0013)
- The single play gate (`playGate`): whether a combatant may play a card in a row, answering `row_unavailable`, `disarmed`, `taunted` (an attack-all card while taunted by a living taunter), `insufficient_resource`, `condition_unmet` (a combo version's staging conditions, stage row only) or `combo_blocked` in that order; rules resolution, valid actions and session intent validation all ask it
- Per-card valid-action discovery (shared by human validation and the AI policy)
- The deterministic enemy AI policy (`chooseEnemyIntent`), which plays the active combatant's AI profile (`ai-profiles.ts`): `rules`, the fixed pass order, or `planner` (the default), the turn planner (`turn-planner.ts`), which searches the rest of its turn on a belief state (`belief-state.ts`), scores end-of-turn positions (`plan-scoring.ts`) and is bounded by a node budget of `resolve` calls (ADR 0006)
- A plain-data deep copy (`clone.ts`) that `resolve` clones at its seam with, faster than `structuredClone` for the planner's many calls

Current files:

- `src/rules/types.ts`
- `src/rules/rng.ts`
- `src/rules/roll.ts`
- `src/rules/initiative.ts`
- `src/rules/content.ts`
- `src/rules/resolve.ts`
- `src/rules/statuses.ts`
- `src/rules/defeat.ts`
- `src/rules/battle.ts`
- `src/rules/valid-actions.ts`
- `src/rules/enemy-policy.ts`
- `src/rules/ai-profiles.ts`
- `src/rules/turn-planner.ts`
- `src/rules/plan-scoring.ts`
- `src/rules/belief-state.ts`
- `src/rules/clone.ts`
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

### Sim

Location: `src/sim/`

Sim is the pure, deterministic balance harness, beside Session: it may import Content, Rules and Session, and only the balance CLI, the CMS Balance Lab (presets, report types and the Markdown summary and its formatters; its runs go through the CLI, ADR 0012) and tests import it. Its seam is `runBalance(request, { catalog }) → BalanceReport`: seeded AI-vs-AI battles, every seed played twice with the teams' seats swapped (varying tiebreaks and RNG draws; the first mover is the team of round 1's first entry, `initial.activeIndex`, which a matchup's `opening` decides), stepped one intent at a time so a turn cap can stop them. The report gives win rates with Wilson intervals, first-mover advantage, game length, per-class damage and block, per-card play rates, synergy outcomes, waste and AI health, and keeps raw totals so `mergeBalanceReports` merges reports over adjacent seed ranges exactly. The shipped presets (`presets.ts`: `pvp-warden-mirror`, `chance-warden`, `disarm-warden`, `taunt-warden`, `pve-warden-vs-queen`, `coop-queen-and-spiders`) and the Markdown summary (`summary.ts`) live here too. It is held to the Rules and Session lint rules.

Current files:

- `src/sim/balance.ts`
- `src/sim/presets.ts`
- `src/sim/summary.ts`
- `src/sim/index.ts`

The balance CLI (`src/cli/balance.ts`, run as `npm run balance`) sits outside Sim. It reads a preset, a request file or (with `--stdin`) request JSON, splits the seed range into chunks that a pool of `worker_threads` plays (`src/cli/balance-runner.ts`, `src/cli/balance-worker.ts`), merges the partial reports, and writes JSON plus a Markdown summary to `balance-reports/`. With `--json-progress` it reports progress as NDJSON on stdout; the CMS Balance Lab runs it that way as a child process (ADR 0012).

### Net

Location: `src/net/`

Net contains shared wire-level types and runtime parsing. It is usable by both the server and browser client but must not contain room state or battle rules.

The protocol defines:

- `ClientMsg` and `ServerMsg`
- Identity messages: `session_establish`, `session_resume`; `session_established`, `session_resumed`, `identity_error`
- Lobby messages (none carries a credential): `create_room {mode}`, `join_room {roomId}`, `leave`, `select_class {classId}`, `set_ai_class {seat, classId}` (a class change brings the class's default deck), `select_deck {deckId}`, `set_ai_deck {seat, deckId}` (the deck override), `set_ready {ready}`, `start`
- Lobby snapshots: `room_state` (a full Room snapshot sent to every seated socket on every change: status, Host, your seat, each seat's occupant, deck, and ready, and the last battle's result) and `room_list` (pushed to browsing sockets)
- Battle messages: `intent`; `update`, `rejected`
- `error` for refusals and malformed input
- Room ID and deck ID grammar, and allow-listed runtime inbound message validation

Current file:

- `src/net/protocol.ts`

Inbound WebSocket payloads are limited to 4 KB by the server bootstrap.

### Server / Transport

Location: `src/server/`

The server is the authoritative runtime. It owns sockets, rooms, seats, the Room lobby lifecycle, timers, and message delivery. It must call the Session module rather than calling Rules directly.

Player identity is server-owned: `src/server/player-sessions.ts` issues an opaque `playerId` plus a separate opaque session credential (`session_establish`/`session_resume`, `identity_error` failures). The Player session is the only ownership credential: every lobby message passes one session gate (the socket's bound, active session, else `identity_error: no_session`), and each seat's ownership is bound to the session's `playerId`. Sessions and seat ownership are process-local: a server restart loses them (ended sessions surface as explicit `identity_error` reasons and the client recovers by establishing a new session) — there is no durability or cross-process recovery.

The room runtime (`src/server/room-runtime.ts`) runs the Room lobby: a Room is `lobby` or `in_battle`, with a server-generated opaque id and a mode locked at creation. Session-bound sockets without a seat are browsing and get `room_list` pushes. A joiner takes the lowest empty human seat (a seat held for a disconnected owner counts as occupied); creating or joining releases any current seat first. The creator is the Host; the role passes to the lowest-numbered seated human when the Host's seat is released. Humans pick their own deck (which clears their ready); the Host may override AI seats' decks; a released seat's deck resets to the mode default. The Host starts once every human seat is filled and ready, and the battle deals each combatant from its seat's deck. A disconnect holds the seat for the session's reconnect grace period; a resume re-seats the new socket with a `room_state` (plus an `update` snapshot in battle). When a battle is won the room returns to its lobby at once, keeping seats and decks and clearing ready; any human seat release mid-battle abandons it. A room closes as soon as its last owned seat is released. There are no reconnect tokens and no idle disposal.

Ownership and Room lifecycle transitions emit safe structured signals (`OwnershipSignal` via the `onSignal` seam, printed as one-line JSON by the entrypoint): session establishment, resume, replacement, disconnect, expiry, termination, and rejected credentials, plus `room_created`, `seat_claimed`, `seat_released` (with its reason), `host_passed`, `battle_started`, `battle_ended` (won or abandoned), and `room_closed`. They carry outcome metadata and the opaque `playerId` only, never credentials or display names; ready toggles and deck choices are not signalled. `onLifecycleEnd` is the one cleanup handoff: an ended session releases its seat through it.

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
- `src/server/player-sessions.ts` — the Player session registry: establish, resume, disconnect grace period, expiry, termination, and the lobby session gate
- `src/server/room-runtime.ts` — the room runtime: the Room lobby lifecycle, seat ownership, per-seat views and event redaction, turn timers keyed by battle and `turnNumber:activeIndex` (unique on a double turn, since the round differs), and acknowledgements with monotonic sequence handling

### Client / Presentation

Location: `src/client/`

The browser client is presentation-only. It renders server-provided views and events and sends intents over the wire.

The client opens on the DOM lobby: a top bar with the display-name chip, a left rail with the Room list and a "New room" button per mode, and a main area with the seat strip, the class gallery above the deck-override gallery, and a footer (Leave, Ready/Unready, the Host's Start). When a battle starts the full-window Konva battle stage takes over: the turn header ("Round N — X's turn", with a Leave button), the turn tracker (this round's initiative order down the left edge), combatant panels, center play area, synergy strip, hand, and chrome (end turn, event log, battle-over note) are all canvas, as are the aim line, drag-to-play, and the end banner (Victory, Defeat, or an abandon, with Return to lobby). The stage is created once at boot and shown or hidden; the lobby DOM shows whenever the battle doesn't. ADR 0005's Konva decision covers the battle screen only. A DOM overlay covers either screen while connecting or reconnecting, with the endpoint diagnostics.

Current files:

- `src/client/main.ts` — bootstrap: wires the connection client, the lobby flow, the DOM lobby, the animator, and the battle screen; shows the lobby or the stage, holds a won battle's banner until its final batch finishes animating, and resets the battle screen on a new battle's first update
- `src/client/connection-client.ts` — the one connection: establishes (with the display name) or resumes the Player session on every open, carries lobby and battle traffic, numbers intents, reconnects with capped backoff, and keeps the credential in `sessionStorage` so a reload resumes and each tab is its own player; an identity failure drops the credential and establishes afresh, and a name change starts a fresh session on a new connection; `?server=` overrides the derived endpoint
- `src/client/lobby-flow.ts` — the lobby flow: a pure reducer from server messages and UI events to the screen (`naming`, `connecting`, `reconnecting`, `browsing`, `lobby`, `battle`, `battle_over`), plus the projected view data the DOM lobby renders (rail entries, seat chips, the class and deck galleries, Ready/Start enablement, the result strip, toasts, the overlay, the end banner); imports only `net` types and content
- `src/client/lobby-view.ts` — the DOM lobby: renders the lobby flow's view and reports clicks; player-supplied names are set as text only
- `src/client/socket-channel.ts` — the resilient socket under the connection client: open, parse, reconnect policy, close-before-heard classification, and `reopen` for a fresh connection
- `src/client/connection-diagnostics.ts` — connection diagnostics (ticket 05): pure classification of transport failures into server-unavailable / http-page-unavailable / ws-endpoint-unavailable via the injected HTTP health probe, with player-readable internals-free messages
- `src/client/event-batch-animator.ts` — event-batch animator (ticket 05): pure presentation sequencing of authoritative update batches — ordered event playback with injectable per-event timing (`battleEventMs`: 900 ms for `DieRolled`, 600 ms otherwise), delayed view commits, and input locking; playback exposure feeds logs/feedback without mutating battle state
- `src/client/battle-screen.ts` — battle screen presentation (ticket 06): the Leave button and end banner pass through to the caller (the banner locks all input until reset), `reset()` clears the previous battle; drives the view-model, draws the turn header, combatant panels, damage/effect floats, the center play area (redrawn as each `CardPlayed` event plays, not only on commit), the hit panels (redrawn with each `DamageDealt`'s HP and block loss as it plays, before its float, until the commit redraws the authoritative panels), the synergy strip, and the hand (per-row play/stage controls, disabled when unplayable, locked, or targeting) through the injected `BattleStage` port, whose panel clicks choose or cancel targets and whose hand input drives card selection, hover, and drag-to-play (a drop on a panel or the synergy strip submits the play it resolves to; anything else returns the card), plus the aim line from the selected or dragged card to its snapped target, following the drop target the stage reports under the pointer, plus the chrome: the end-turn control (enabled only when the turn can be ended and nothing blocks input, and disabled again once clicked until the next commit), the event log (the 50 most recent entries), and one notice (the battle-over note); owns no DOM; every intent leaves through one callback and all input (clicks, end turn, hovering) is ignored while the animator holds the presentation lock, with the hand drawn locked
- `src/client/battle-stage.ts` — Konva `BattleStage` (battle-screen-konva-rendering epic): one `Konva.Stage` scaled to fit the window and refitted on resize, a backdrop layer, one layer per region, a chrome layer, and a drag layer on top; draws the turn header, enemy-row and own-cluster panels (a class medallion over the top-left corner — the small image, or the tinted initials placeholder, swapped once on a load error — the seat name over the class name, HP as a value and a full-width bar whose fill tweens from the last drawn value by combatant id, block, energy as pips after the class's energy name, statuses, deck/discard), floats that rise and fade while their panel flashes (and shakes on damage) within the per-event window, the center play area (one slot per combatant index with its name, last played card's art via `konva-card-art.ts` and name; dashed placeholder until it plays), the synergy strip (staged slots tinted by colour with owner, card, colour, and expiry turn; empty slots as dashed placeholders), the hand along the bottom edge (art, name, summary, both row controls with costs; selected card raised, hovered card highlighted; the whole hand dimmed while locked, and kept clear of the chrome corners), and the chrome (end-turn control bottom-right, drawn disabled when not enabled; event log bottom-left showing the most recent entries that fit; the notice across the center play area); draws the aim arrow and lifts a dragged drag-eligible card (scale and shadow; an invalid drop tweens it back to its slot); reports the combatant panel a click hit, end-turn clicks, hand row clicks, pointer enter/leave, drags and drops, and the drop target under the pointer; deliberately not unit-tested (ADR 0005)
- `src/client/stage-layout.ts` — battle stage geometry: the fixed logical resolution, the uniform letterboxed fit to a window, region rects top to bottom (plus the `TRACKER` column on the left edge), combatant panel slot rects, synergy slot rects (narrowing evenly when too many), and hand card rects (overlapping evenly when the hand is too wide)
- `src/client/battle-view-model.ts` — battle screen view-model (battle-screen-view-model epic): pure plain-data projection of `BattleView` into turn state (header text "Round N — X's turn", end-turn availability), the turn tracker (`computeTurnOrder`: one entry per `initiative` entry with name, class, roll, bonus, total and a done/active/upcoming/dead state) and per-combatant panel data (with the class name, energy name, small image URL, and placeholder resolved by `classId` from bundled content) split into the enemy row and own-status + ally cluster regions, the synergy strip (per slot: empty, or owner, card, colour, and expiry turn, resolved against the injected card catalog), the last played card per combatant folded from played `CardPlayed` events, played `DamageDealt` events folded into the drawn panels (`applyPlayedEventToPanels`: the target's HP and block lowered, clamped at 0, as presentation only — the next commit replaces them), and the center play slots built from it (one per combatant index, dead or alive: empty, or the card's definition and name, plus the result die folded from that combatant's played `DieRolled` until its next `CardPlayed`), Chance cards' die badge (glyph, Hit number, die size, odds) and face-range effect lines, plus the hand (per card: definition, effect summary, per-row cost, playability, and disabled reason from the server's valid actions, and hover/selected flags from the pure `HandInteraction` transitions the renderer drives), and targeting mode as pure `TargetingState` transitions (selecting a card row submits directly with at most one valid target or enters targeting with several; choosing a valid target submits and exits, anything else cancels), drag-to-play (drag eligibility, `DropTarget` panel or synergy strip, `validDropTargets` and the play `resolveCardDrop` submits, drag start cancelling targeting), the aim line's `snapAimTarget` (hovered valid target, else the first), and per played event the visual-effect requests it triggers (its event log entry, then a damage float of the HP lost (`-amount`, already net of block) or 'blocked' when block absorbed the whole hit, or a `+amount` effect float, addressed to the target's panel index and region); the Konva renderer only maps it onto nodes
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

`RoomRuntime.handleMessage()` and `disconnect()` translate protocol messages into lobby and Session operations, and Session results into per-seat protocol updates. It does not implement card rules.

### Lobby flow seam

`lobbyFlow()` and `projectLobbyView()` are the client's one place for screen decisions: server messages and UI events in, screen state and lobby view data out, with no DOM or Konva.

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
- `test/battle-view-model.test.ts` — battle screen view-model on plain data, importing nothing from the battle screen: turn state and end-turn availability, combatant panels/regions, combo strip, last-played-card tracking and center play slots, and hand cards (costs, playability, disabled reasons, hover/selection transitions), targeting transitions (enter, direct submit, valid/invalid target), drag eligibility, valid drops and drop resolution (panel, untargeted own panel, synergy strip, invalid), aim-line snapping, and emitted visual-effect requests (log entries; full, partially blocked, and fully blocked damage floats; effect floats), and played damage folded into the panels (HP and block lowered and clamped, same reference when unaffected); shared view fixtures live in `test/battle-view-fixtures.ts`
- `test/battle-screen.test.ts` — battle screen wiring against a fake `BattleStage`, no DOM: turn header, panels, center play area, combo strip, and hand drawn on the stage, center play slots redrawn as `CardPlayed` events play, hit panels redrawn as `DamageDealt` events play (per-hit and cumulative HP and block, clamped, redrawn before the float, replaced by the next commit), header ticking, hand row play (single-target submit, multi-target targeting, unplayable ignored) and hover, the aim line (click targeting and drag, snapping, fallback, clearing) and battle-over notice, stage click-to-target and click-to-cancel, drag-to-play on panels and the synergy strip, end-turn enablement and intent, event log with its 50-entry cap, stage floats cleared on commit, animation locking (ticket 06)
- `test/dev-scripts.test.ts` — pins the documented `pnpm dev:lan` script shape: server + LAN-exposed dev client (LAN playtest ticket 07)
- `test/room-runtime.test.ts`, `test/session-room-binding.test.ts`, `test/ownership-signals.test.ts` — the Room lobby through the room runtime with fake sockets, a fake clock, and a signal collector: browsing and the room list, seats, Host passing, ready and start, deck selection and authority, refusals, resume re-seating, battle end and rematch, abandon, and signal sets and ordering (shared fakes in `test/lobby-fixtures.ts`)
- `test/lobby-flow.test.ts` — the lobby flow reducer on plain message fixtures: every screen transition and projected view field
- `test/connection-client.test.ts` — the connection client over fake sockets: establish vs resume from `sessionStorage`, identity-failure and name-change credential replacement, reconnect backoff, and message routing
- `test/integrated-runtime.test.ts` — create → join → pick decks → ready → start → win → rematch, plus an abandon, with replay and architectural-boundary checks
- `test/turn-planner.test.ts` — the `planner` profile through `chooseEnemyIntent` only: scenario choices, legality across generated states and whole battles, determinism, no cheating on hidden information, the node budget, and full end-of-turn scoring
- `test/balance.test.ts`, `test/balance-cli.test.ts` — the Sim seam: determinism, merge invariance, seat swapping, draws, Wilson intervals, rejections and stalls, metrics, presets, the worker-split CLI runner and the Markdown summary
- `test/balance-smoke.test.ts` — the fixed-seed balance smoke run inside `verify`: no rejections or stalls over the shipped presets under both profiles, sampled replay equality, and a loose mirror band
- `test/integration-round-trip.test.ts` — repository-level integration proof (ADR 0004): editor save → validated catalog → mode-spec deck resolution → rules engine play, plus the client art reference against real `src/art/` files and the editor-only dependency bundle boundary

- Seeded RNG repeatability
- Seeded shuffle repeatability
- Rejection without state mutation
- Rules immutability at the Session seam

Required future test groups include:

- Status ticking and clamping
- Block-before-health damage
- Strength and frail modifiers
- Combo staging, pairing (partner and self), replacement, expiry, and fizzle
- Team-scoped and globally-scoped combos
- Cooperative shielding and healing
- EnemyPolicy pass ordering (the `rules` profile)
- Simultaneous death
- Replay equivalence
- Per-seat event redaction
- Protocol parsing and payload limits
- Turn timer behavior

## Tooling

Project commands:

```bash
pnpm install                      # install root dependencies
(cd src/cms && npm install)  # install editor dependencies

pnpm verify                       # the single supported check (ADR 0004):
                                  # root + editor type checks, lint, tests,
                                  # content validation, asset checks, and
                                  # production builds

pnpm build                        # TypeScript type-check (root)
pnpm build:client                 # production Vite build of the game client
pnpm test                         # node:test through tsx (includes content
                                  # validation and asset checks)
pnpm lint                         # ESLint
pnpm balance <preset|file.json>   # balance run across worker threads
                                  # (--seeds, --from, --workers, --out, --name;
                                  # --stdin and --json-progress for the CMS)
pnpm dev                          # dev server + dev client together
pnpm dev:server                   # Start the WebSocket server
pnpm dev:client                   # Start the Vite client
pnpm dev:lan                      # LAN playtest stack: server + LAN-exposed
                                  # client (see docs/lan-playtest.md)
```

The card editor (see `src/cms/README.md`) is developed from its own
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
- Nothing in the game imports editor-only code (`src/cms/`), Svelte,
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
