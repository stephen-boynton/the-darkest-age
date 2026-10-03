# Matchmaking and Player Identity

**Status:** `draft`

**Goal:** Turn the completed direct-connect multiplayer runtime into a player-facing service where people can identify themselves, find an appropriate match, and enter an authoritative room without manually coordinating room connections.

## Problem / Opportunity

The completed epics now provide the deterministic rules engine, combat behavior, canonical content and art integration, and the authoritative WebSocket runtime for direct room play. The runtime can host a battle, but it still assumes that clients already know how to reach a room and relies on process-local reconnect tokens rather than a durable player identity.

That is sufficient for an internal playable vertical slice, but not for a game that a player can reliably enter. The next milestone should establish the access layer around the existing room boundary: identify a player, express their desired mode, place compatible players together, and hand them off to the existing authoritative session without moving matchmaking concerns into Rules or Session.

## Scope

- Define a player identity contract suitable for the current browser client and server, with a deliberately limited authentication boundary appropriate to this stage.
- Add a lobby/matchmaking flow for the supported game modes (`pve`, `coop_skirmish`, and `pvp`) that accepts queue requests, groups compatible players, and creates or assigns an authoritative room.
- Preserve the existing room and seat-assignment semantics while replacing manual room discovery with a server-owned match allocation result.
- Support cancellation, disconnects, duplicate queue requests, unavailable modes, and queue cleanup without creating orphaned rooms or stranded players.
- Connect identity to reconnect and room membership so reconnect behavior is based on an authenticated player/session relationship rather than only an unguessable process-local token.
- Add the minimum protocol messages and client flow for entering a lobby, joining or leaving a queue, receiving match-found information, and transitioning into the existing battle client.
- Add observability for queue depth, match latency, allocation failures, room creation, disconnects, and rejected identity/session operations.
- Prove the complete flow with deterministic unit, protocol, integration, and browser-facing tests while preserving `pnpm verify` and the existing import-direction rules.

## Out of Scope

- Changing card rules, combat balance, AI behavior, battle resolution, event redaction, or client-side simulation.
- A new room, battle, or transport architecture; matchmaking must terminate at the existing authoritative Room boundary.
- Competitive rating, ranking, seasons, parties, friends, invites, chat, moderation tools, or social graphs.
- Full production account management such as email verification, password recovery, billing, third-party OAuth, or fine-grained authorization roles.
- Durable battle-state persistence, cross-process room failover, replay hosting, or horizontal server scaling; those belong to a separate persistence/operations milestone.
- Spectator mode or observer matchmaking.
- Player-facing deckbuilding or new content authoring; canonical content and the editor remain upstream dependencies.
- A visual redesign beyond the lobby, queue state, match-found, and reconnect states required to enter a battle.

## Success Criteria

- [ ] A client can establish an identity/session, select a supported mode, enter a queue, cancel it, and receive clear authoritative success or error responses.
- [ ] Compatible queued players are matched exactly once, assigned valid seats in an authoritative room, and transition into the existing battle protocol without bypassing `BattleSession` or duplicating rules logic.
- [ ] PvE, co-op, and PvP matchmaking enforce their required player counts and never mix incompatible modes or stale queue entries.
- [ ] Disconnects, duplicate requests, cancellation races, server rejection, and reconnects leave no duplicate assignments, orphaned queue entries, or unintentionally occupied seats.
- [ ] Identity/session ownership is enforced for queue entries, match assignments, room reconnects, and battle updates; one player cannot claim another player's seat or assignment.
- [ ] The end-to-end flow is covered from clean checkout by the repository's supported verification workflow, including protocol and concurrency/race tests.
- [ ] Operational signals make queue health, match latency, allocation failures, and active assignments diagnosable without inspecting application internals.

## Sub-features / Phases

The coherent pieces of work that will each need their own spec. List in roughly the order they would be implemented.

| #   | Name                                       | Description                                                                                                                                                                          | Size   |
| --- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| 1   | Identity and session contract              | Define the minimal player identity, session ownership, lifecycle, and protocol contracts that extend the current reconnect model without pretending to be a complete account system. | medium |
| 2   | Matchmaking domain and queue lifecycle     | Implement pure queueing/allocation decisions and server-owned lifecycle handling for mode compatibility, cancellation, expiry, deduplication, and capacity.                          | large  |
| 3   | Room handoff and ownership enforcement     | Integrate successful allocations with Room creation, seat assignment, reconnect, disconnect, and authoritative update delivery.                                                      | large  |
| 4   | Lobby and battle-entry client flow         | Add the browser states and protocol handling for identity/session setup, mode selection, queue status, match found, cancellation, and transition into the existing battle canvas.    | medium |
| 5   | Failure, race, and abuse hardening         | Verify concurrent queue operations, stale messages, replayed requests, disconnect races, rate limits, and unauthorized room/seat access.                                             | large  |
| 6   | Operational verification and documentation | Add metrics/logging, local development fixtures, end-to-end verification, and documentation for running and diagnosing the matchmaking flow.                                         | medium |

## Dependencies

**Upstream:**

- [Authoritative Multiplayer Runtime](../completed/authoritative-multiplayer-runtime/epic.md) — authoritative rooms, seats, reconnect semantics, protocol, timers, client update flow, and end-to-end verification.
- [Core Rules Engine](../completed/core-rules-engine/epic.md) and [Combat Systems](../completed/combat-systems/epic.md) — stable mode contracts and deterministic battle behavior.
- [Integrate Card Editor and Art Assets](../completed/integrate-cms-and-art/epic.md) — canonical content and client presentation boundaries.
- `ARCHITECTURE.md` and ADRs 0001–0004 — especially the downward import direction, server authority, and clean-checkout verification workflow.

**Sequencing:** Identity/session ownership should be defined before queue allocation. Queue allocation should be proven independently before it is connected to Room creation. The client lobby can be developed against protocol fixtures, but battle entry should not be considered complete until it uses the existing Room and BattleClient path.

**Downstream:** This epic unlocks a real entry point for external play and provides the ownership boundary needed for later durable player accounts, persistent match/replay history, parties, spectator access, and production scaling.

## Risks and Assumptions

- **Risk:** Adding identity can accidentally become an unfinished account system. The first spec must explicitly separate a stable player/session identity from authentication, profile, and authorization features.
- **Risk:** Queue allocation and Room seat assignment may each attempt to own the same state. There must be one serialized handoff and one source of truth for assignment ownership.
- **Risk:** In-memory queues are vulnerable to process restarts and multi-instance deployment. This epic assumes one server process and treats durable queues as a later operations/persistence concern.
- **Risk:** Reconnect semantics may be weakened if identity is layered on top of, rather than integrated with, the existing reconnect token and seat ownership model.
- **Risk:** A queue can create poor player experience if there is no explicit cancellation, timeout, or failure state. All terminal states need protocol-level behavior and client presentation.
- **Assumption:** The supported modes and player counts in `SPEC.md` are authoritative; matchmaking does not introduce new game modes.
- **Assumption:** A minimal development identity mechanism is acceptable initially, provided ownership checks and replacement points for stronger authentication are explicit.
- **Assumption:** Production deployment, durable storage, and horizontal scaling are intentionally deferred rather than silently implied by this milestone.

## Further Notes

This is the recommended next epic because the completed work already reaches the battle boundary, while the clearest remaining product gap is how a player gets into that battle. It deliberately does not absorb every downstream concern named by the runtime epic. Persistence/operations, richer presentation, and spectators should remain separate epics so each can establish its own storage, security, and protocol boundaries.

The first follow-up should be a `to-spec` pass on **Identity and session contract**, since its choices constrain queue ownership and reconnect behavior. The remaining phases can then be specified against that contract.
