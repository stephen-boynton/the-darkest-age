# Identity and Session Contract

**Status:** `ready-for-agent`
**Label:** `ready-for-agent`

## Problem Statement

The current authoritative multiplayer runtime can place a client directly into a manually named room, but it does not establish who the player is before granting room or seat access. Reconnect currently depends on a process-local room token. That token is useful as a transport credential, but it is not an explicit player/session ownership contract and cannot be shared consistently with the upcoming lobby and matchmaking flow.

As a result, the server has no first-class way to associate a queue entry, match assignment, room seat, reconnect, or battle update with one player session. Later matchmaking work could otherwise duplicate ownership state or accidentally treat a new socket as a new player. The project needs the smallest identity boundary that makes ownership and reconnect explicit without growing into an unfinished account system.

## Solution

Introduce a server-owned, development-stage player identity and session contract shared by the browser client, protocol layer, and authoritative server runtime.

A client establishes a player session through the server and receives an opaque session credential plus a stable player identifier for that server lifetime. The client presents that credential on subsequent lobby, queue, room, and reconnect messages. The server—not the client—decides whether the credential is valid, which player owns it, whether the session is active or disconnected, and which room seat or queue entry it may access.

Link the existing room seat/reconnect behavior to this session ownership record. A reconnect rebinds the same player session and seat; it does not create a second identity, seat, queue entry, or assignment. All identity failures are explicit protocol errors and do not mutate room, queue, or battle state.

The contract deliberately stops at server-issued identity and session ownership. It does not claim to authenticate a human, provide accounts, persist profiles, or authorize roles. Its interfaces must leave a clear replacement point for stronger authentication later.

## User Stories

1. As a new browser player, I want to establish a server session, so that the game can identify my connection before granting access to multiplayer features.
2. As a new browser player, I want to receive an opaque player identifier, so that the server can associate my later actions with one player without trusting a client-chosen name.
3. As a returning browser client, I want to resume my existing session with a session credential, so that reconnecting does not create a second player identity.
4. As a player, I want the session credential to be opaque, so that its format does not expose room, seat, mode, or implementation details.
5. As a player, I want identity establishment to succeed or fail with an explicit server response, so that the client never has to infer whether it is authorized to continue.
6. As a player, I want malformed identity messages to be rejected without side effects, so that bad input cannot create sessions or alter multiplayer state.
7. As a player, I want an invalid or expired credential to produce a clear error, so that I can restart the session instead of seeing an unexplained lobby or battle failure.
8. As a player, I want a session to have an explicit lifecycle, so that disconnected, resumed, expired, and terminated states behave predictably.
9. As a player, I want a temporary network disconnect to preserve my identity during the existing reconnect window, so that I can return to the same room seat.
10. As a player, I want a reconnect to replace the old socket rather than duplicate it, so that one player cannot accidentally control a seat from two active connections.
11. As a player, I want reconnect to restore my current room or lobby state, so that I do not lose ownership context while returning to the game.
12. As a player, I want the server to reject attempts to use another player's credential, so that a client cannot claim another player’s room seat or assignment.
13. As a player, I want identity ownership to apply consistently to queue entries, match assignments, room seats, and battle updates, so that all multiplayer stages have the same security boundary.
14. As a player, I want a session that has no active socket to remain distinguishable from a session that was never established, so that disconnect cleanup and reconnect behavior are deterministic.
15. As a player, I want a session to expire after its defined lifetime or cleanup policy, so that abandoned ownership does not remain active forever.
16. As a player, I want expiration to clean up my outstanding room or lobby ownership according to defined rules, so that abandoned seats and queue entries do not remain stranded.
17. As a player, I want a duplicate session-establishment request to have defined behavior, so that retries do not create surprising identities or credentials.
18. As a player, I want retry-safe session establishment, so that a lost response does not force me to guess whether the first request succeeded.
19. As a player, I want the server to distinguish identity errors from room and battle errors, so that the client can present the correct recovery action.
20. As a player, I want identity messages to remain within the existing protocol payload limit, so that the new contract does not weaken transport safeguards.
21. As a lobby client, I want to send my session credential with future lobby operations, so that matchmaking can enforce ownership without inventing a second identity mechanism.
22. As a lobby client, I want to be told when my session is required before selecting a mode or joining a queue, so that the UI can return to identity setup instead of issuing unusable requests.
23. As a battle client, I want the established identity/session relationship to coexist with the existing authoritative Room and BattleSession flow, so that identity does not move rules or battle orchestration into the transport protocol.
24. As a battle client, I want a successful reconnect to receive the same authoritative per-seat view and permitted actions as before disconnect, so that reconnect does not reveal hidden information or bypass server authority.
25. As a server operator, I want identity/session operations to be observable, so that rejected establishment, resume, replacement, expiration, and ownership failures can be diagnosed.
26. As a server operator, I want the identity contract to work with the current single-process development server, so that this milestone does not imply persistence or horizontal scaling.
27. As a future authentication implementer, I want identity issuance separated from authentication and profile data, so that stronger credentials can replace the development mechanism without changing queue, room, or rules contracts.
28. As a future matchmaking implementer, I want one authoritative player/session ownership record, so that queue lifecycle and Room seat assignment cannot each claim ownership independently.
29. As a test author, I want deterministic identity and session collaborators, so that lifecycle, reconnect, expiry, and race behavior can be proved without waiting on real time or random values.
30. As a player, I want server restarts to have an explicitly defined outcome, so that I do not mistake the current in-memory limitation for durable account or room recovery.

## Implementation Decisions

- Define a shared protocol contract for identity establishment, session resume, and identity/session failure responses. The contract must carry only the minimum opaque credential and identifiers needed by the client and server.
- Use a server-issued opaque `playerId` as the player identity and a separate opaque session credential for proving control of that identity. A client may provide presentation data such as a display name only if it is explicitly treated as non-authoritative metadata; it must not be used as ownership.
- Keep identity issuance deliberately development-scoped and server-local. Do not add passwords, email, OAuth, account profiles, durable storage, or role authorization.
- Model session ownership explicitly, including at least established, active, disconnected/reconnectable, and expired/terminated outcomes. The exact internal representation is private to the server boundary.
- Make the session credential the authority for reconnect and ownership checks. The existing room reconnect token must either be replaced by or cryptographically/structurally bound to the session ownership contract; two independent credentials must not be able to disagree about seat ownership.
- Preserve the existing Room and seat-assignment semantics. Identity/session code may authorize a seat and rebind a socket, but it must not implement battle rules, call the Rules layer directly, or create a second battle state.
- Establish one serialized ownership transition for session bind, socket replacement, room reconnect, and later queue attachment. A stale socket or stale request must not detach a newer binding or reclaim a released seat.
- Make session operations idempotent where retries are expected. Repeating a valid resume or an already-applied bind must return the current authoritative state rather than create duplicate sessions or assignments.
- Require identity/session validation before queue, room, seat, or battle operations. Invalid credentials must fail before mutation; errors must not reveal another player's room, seat, queue position, or battle view.
- Keep the contract compatible with the supported mode vocabulary already used by the content and rules layers (`pve`, `coop`, and `pvp`). This spec does not define matchmaking policy or alter mode specifications.
- Define cleanup handoff points for the later matchmaking and room lifecycle work: session disconnect notification, session expiration, queue detachment, and room-seat release must be explicit outcomes rather than implicit map deletion.
- Treat process restart as session loss for this milestone. Do not promise identity, queue, room, or battle recovery across restart; document that durable ownership is a later persistence/operations concern.
- Add structured operational signals for session establishment, resume, replacement, disconnect, expiry, rejected credential use, and ownership conflicts. Signals must be safe to emit without session credentials or other secrets.
- Preserve the current 4 KB inbound message limit and runtime parsing boundary. Identity messages use the same unknown-input-to-trusted-message path as existing protocol messages.
- Keep the client presentation minimal: enough state to establish/resume a session, retain the opaque credential for the current client lifetime, show identity/session failures, and continue into the existing lobby or battle state. No visual redesign or account screen is required.

## Testing Decisions

- Use the highest existing externally visible seam: the authoritative server runtime's message-handling and disconnect/reconnect interface with injected socket, clock, credential, and identity collaborators. Tests should assert emitted protocol messages and observable ownership behavior, not private maps or helper call order.
- Add protocol-boundary coverage for valid identity establishment/resume messages, malformed payloads, unknown fields or invalid credential shapes where relevant, payload limits, and rejection without state mutation.
- Add lifecycle coverage for first establishment, retry/idempotency, valid resume, invalid/expired resume, disconnect, reconnect within the allowed window, expiration, and process-local restart semantics.
- Add ownership coverage proving that one session cannot bind another session's room seat, queue attachment, match assignment, or battle update; stale sockets cannot replace newer bindings; and duplicate requests do not create duplicate ownership records.
- Add integration coverage that establishes a session, enters the existing direct-connect room flow, disconnects, resumes, and receives the same authoritative per-seat snapshot without bypassing Room or BattleSession.
- Add race-oriented deterministic coverage for resume versus disconnect, socket replacement versus stale close, expiration versus resume, and repeated establishment/resume messages. The tests must control time through the existing injectable clock rather than sleeping.
- Add observability assertions at the public signal boundary where practical: successful and rejected operations expose safe event names and outcome metadata without credentials or hidden battle data.
- Follow existing Node test-runner and injected-collaborator prior art in the room-runtime, protocol, reconnect, and timer tests. Extend those tests at the server/protocol seam instead of testing implementation details of identity storage.
- The feature is complete only when the repository's supported `pnpm verify` workflow remains green, including type checks, tests, content validation, asset checks, and production builds.

## Out of Scope

- Full authentication, account registration, email verification, password recovery, third-party OAuth, billing, profiles, friends, parties, invites, moderation, or role-based authorization.
- Durable player identity, durable sessions, durable queue state, durable room state, cross-process recovery, horizontal scaling, or failover.
- Matchmaking selection, queue compatibility, queue capacity, match latency policy, or room allocation policy; those belong to the matchmaking and queue lifecycle spec and consume this contract.
- Changes to card rules, combat behavior, AI, canonical content, mode specifications, BattleSession rules orchestration, event redaction, or client-side simulation.
- Spectator access, replay ownership, ranking, rating, seasons, social features, or player-facing deckbuilding.
- A new transport or room architecture. Identity ends at authorization and ownership handoff into the existing authoritative Room boundary.
- A visual redesign beyond the minimum identity/session setup, failure, reconnect, and continuation states.

## Further Notes

This spec is the first follow-up to the Matchmaking and Player Identity epic because its ownership decisions constrain every later queue and Room handoff decision. The central architectural rule is that identity/session ownership is one server-owned source of truth: matchmaking may reference it, and Room may consume it, but neither may invent a competing player identity.

The primary testing seam is intentionally the existing Room runtime boundary, with protocol parsing exercised through the same public message path. This keeps tests focused on what a browser client and server can observe while proving the important cross-cutting races and reconnect behavior.

The current runtime uses process-local reconnect tokens and the current protocol uses direct room joins. Implementation may preserve wire compatibility temporarily or introduce a versioned transition, but the finished contract must make identity/session ownership explicit before matchmaking work is merged.
