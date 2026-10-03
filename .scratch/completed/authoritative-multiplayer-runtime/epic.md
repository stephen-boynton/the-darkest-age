# Authoritative Multiplayer Runtime

**Status:** `draft`

**Goal:** Turn the completed deterministic Rules and integrated content/art foundations into a playable authoritative multiplayer game by completing Session orchestration, WebSocket rooms, reconnect and timer behavior, per-seat protocol views, and the browser battle presentation.

## Problem / Opportunity

The repository now has the core deterministic battle engine, combo and enemy-policy behavior, canonical card/deck content, and shared art-serving/presentation seams. The remaining gap is the playable runtime described by `SPEC.md`: human players cannot yet join a room, receive an authoritative seat-specific battle view, submit intents over WebSocket, reconnect, or see a complete battle rendered and animated in the browser.

This milestone connects the existing layers without moving rules into the client. The server must remain authoritative, `BattleSession` must remain the sole caller of `resolve()`, hidden information must not leak through protocol messages, and the client must render server updates rather than simulate the battle locally.

## Scope

- Complete `BattleSession` orchestration around the existing Rules seam, including automatic phase advancement, deterministic AI turns, battle completion, human intent logging, and replay-compatible state flow.
- Add per-seat `BattleView` generation with complete own-combatant information and redacted information for other combatants.
- Redact `CardsDrawn.cardIds` per viewer while preserving event counts and public events.
- Implement the authoritative WebSocket room runtime: room creation, mode selection, human seat assignment, waiting/full-room behavior, intent submission, update broadcasts, rejection delivery, and room disposal.
- Implement reconnect tokens, session-storage-compatible rebinding, old-socket replacement, and snapshot updates after reconnect.
- Enforce protocol boundaries: runtime parsing, room-id and sequence validation, monotonic per-connection sequence handling, and the 4 KB inbound payload limit.
- Implement human turn timers keyed by `turnNumber:activeIndex`, automatic `END_TURN` on expiry, and synchronous AI turns without timers.
- Complete the browser WebSocket client, reconnect backoff, update acknowledgement handling, and authoritative view/event consumption.
- Build the canvas battle presentation from the SPEC: turn header, enemy and ally panels, synergy strip, hand, valid-action affordances, targeting mode, end-turn control, event log, and floating combat feedback.
- Implement the event animator that queues update batches, delays view commits until event playback completes, ignores input during animation, and commits empty-event snapshots immediately.
- Add integration, protocol, room, reconnect, timer, redaction, animation, and end-to-end tests while preserving the existing `pnpm verify` workflow and import-direction constraints.

## Out of Scope

- Matchmaking, accounts, authentication beyond in-memory reconnect tokens, lobbies, or persistent player profiles.
- Persistence beyond process memory, server clustering, horizontal scaling, or durable replay storage.
- Spectator mode; the protocol may reserve spectator seat `-1`, but no spectator experience is delivered here.
- Player-facing deckbuilding or content-authoring features; those belong to the completed content/editor milestone and future work.
- New rules, card effects, combo behavior, AI heuristics, or balance changes except where required to expose an already-completed Rules/Session contract.
- Client-side prediction, lockstep simulation, or exposing the battle seed/deck order to clients.
- Full visual redesign, responsive mobile-specific layouts, audio, VFX beyond the specified event animation, or production deployment infrastructure.
- Replacing the canonical content/art layout or bypassing the shared art contract and asset-serving boundary established by ADRs 0001–0004.

## Success Criteria

- [ ] A clean checkout can start the supported server and client workflow and a human can join a `pve`, `coop`, or `pvp` room using the documented query parameters.
- [ ] The server creates a `BattleSession` only when the required human seats are present, sends each seat its `joined` and `waiting`/initial `update` messages, and never calls Rules directly from transport code.
- [ ] A valid human intent produces an authoritative update with events, a seat-specific view, valid actions, and the correct acknowledgement only for the submitting seat.
- [ ] Invalid, out-of-turn, malformed, duplicated, or non-monotonic intents are rejected without mutating room or battle state; rejection messages are private to the submitting seat.
- [ ] Own hands and draw events are visible only to the owning seat; other seats receive `hand: null`, counts, and `CardsDrawn.cardIds: null` while all public battle information remains synchronized.
- [ ] A disconnected seat can reconnect with its room token, replace its old socket, receive a no-event snapshot, and retain its seat; disconnected rooms are disposed after five minutes with no sockets.
- [ ] Human turns expire after 60 seconds based on `turnNumber:activeIndex`, submit `END_TURN`, and broadcast the same authoritative result as a human submission; AI turns do not wait on a timer.
- [ ] The client renders the required battle layout, card art, synergy slots, statuses, resources, valid-action availability, targeting state, event log, and turn timer from server data only.
- [ ] Event batches animate in order; the view is committed after the final event, input is disabled while animating, and empty-event reconnect snapshots commit immediately.
- [ ] End-to-end tests prove deterministic replay remains intact through Session, protocol tests cover malformed and oversized frames, and room/client tests cover seat assignment, reconnect, timer, redaction, and update sequencing.
- [ ] `pnpm verify` passes, including the existing content/art/editor integration checks and bundle-boundary restrictions.

## Sub-features / Phases

| #   | Name                               | Description                                                                                                                                                       | Size   |
| --- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | Session turn orchestration         | Finish `BattleSession` auto-advance, AI execution, battle-over handling, valid-action refresh, and replay-compatible intent flow.                                 | large  |
| 2   | Per-seat views and event redaction | Define and implement authoritative `BattleView` snapshots plus ownership-aware hand and `CardsDrawn` redaction.                                                   | medium |
| 3   | Room and seat lifecycle            | Implement room collection, mode initialization, human seat assignment, waiting/full behavior, socket replacement, reconnect tokens, and idle disposal.            | large  |
| 4   | Protocol and intent delivery       | Harden runtime message parsing, sequence/ack semantics, payload limits, private rejections, and full-update broadcasting.                                         | medium |
| 5   | Turn timer and server runtime      | Add timer ownership keyed to the active turn, expiry-driven `END_TURN`, synchronous AI progression, and clean server shutdown behavior.                           | medium |
| 6   | Browser transport client           | Add WebSocket connection management, token persistence, exponential reconnect backoff, message handling, and intent submission.                                   | medium |
| 7   | Battle presentation and animation  | Implement the canvas layout, panels, hand interactions, targeting, valid-action affordances, event log, floating numbers, and delayed authoritative view commits. | large  |
| 8   | Runtime integration hardening      | Exercise pve/co-op/pvp flows end to end and document commands, protocol assumptions, failure behavior, and the authoritative client/server boundary.              | medium |

## Dependencies

**Upstream:**

- [Core Rules Engine](../completed/core-rules-engine/epic.md) — deterministic state transitions, mode construction, validation, and replay seam.
- [Combat Systems](../completed/combat-systems/epic.md) — combo mechanics, AI policy, cooperative effects, and redaction-related event shapes.
- [Integrate Card Editor and Art Assets](../completed/integrate-cms-and-art/epic.md) — canonical content, art contract, serving boundary, client card-art seam, and integrated verification workflow.
- ADRs 0001–0004 and the import-direction rules in `ARCHITECTURE.md`.

**Sequencing:** Session and per-seat view contracts should be stabilized before Room and client work. Room/protocol behavior should be in place before the browser animator is finalized. Integration hardening follows the individual runtime seams but should be exercised throughout.

**Downstream:** This epic unlocks a complete playable vertical slice and provides the runtime boundary for later matchmaking, persistence, spectator support, richer presentation, and production deployment work.

## Risks and Assumptions

- **Risk:** Session state transitions, automatic phases, and AI turns can create loops or duplicate events. A hard advancement guard and explicit tests for human/AI boundaries are required.
- **Risk:** A full view update after every accepted intent avoids client desynchronization but may expose accidental private fields. View construction must be an allow-list projection, not a shallow copy of `BattleState`.
- **Risk:** Reconnect and timer races can produce duplicate submissions or updates. Room operations need a single serialized mutation path and timer invalidation keyed to the active turn.
- **Risk:** Browser animation delays can make the displayed view lag behind the server. The client must queue events and commit the associated snapshot at the defined boundary without attempting local simulation.
- **Risk:** The current protocol bootstrap and client canvas are minimal seams, not complete implementations. Specs should preserve those seams rather than introduce a second transport or rendering architecture.
- **Assumption:** The process-memory room model and random reconnect UUID tokens in `SPEC.md` are sufficient for this milestone; security hardening and durable identity are future work.
- **Assumption:** The existing placeholder `shared_skirmish` content and completed Rules behavior are accepted inputs; balancing and content replacement are not prerequisites for runtime completion.

## Further Notes

- The client must never import or call `resolve()`. It may consume Net types and card/art presentation helpers only.
- The server must call `BattleSession.submitIntent()` and translate its results into protocol messages; it must not duplicate card validation or enemy-policy decisions.
- `update` messages always carry a complete seat-specific view so lost or reordered event batches do not permanently desynchronize state. `ackSeq` is only populated for the submitting seat.
- A reconnect snapshot contains no replayed events. It commits immediately on the client, while normal updates wait until their event batch finishes animating.
- The final implementation should extend the existing tests and `pnpm verify` rather than create a separate runtime test command.
