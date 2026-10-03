# LAN Multiplayer Playtest Readiness

**Status:** `draft`

**Goal:** Make the completed authoritative multiplayer runtime easy and reliable for several people on the same local network to launch, join, reconnect to, and play together without requiring production networking, matchmaking, or public deployment.

## Problem / Opportunity

The repository now contains the deterministic rules and combat systems, canonical content and art integration, authoritative rooms, player-session ownership, reconnect behavior, and a browser battle client. The next useful product milestone is not a production service: it is a credible multiplayer playtest with fellow players on the same LAN.

Today, a developer can run the pieces, but a LAN playtest still depends on implementation knowledge: server bind and advertised address behavior, client URL configuration, room/session setup, firewall assumptions, start-up coordination, failure recovery, and diagnosis of problems across multiple browsers. Without tightening those seams, the first group playtest will spend its time debugging environment and connection issues rather than evaluating the game.

This epic creates a bounded local-network release slice. It treats the existing Room and BattleSession runtime as authoritative, preserves direct room entry, and deliberately postpones public hosting and production-grade networking until LAN play has produced useful gameplay feedback.

## Scope

- Make the development server explicitly usable from other devices on the local network, including deliberate host/bind configuration and a safe advertised client URL.
- Define a simple manual room-entry flow for host and fellow players using LAN addresses, room IDs, modes, and the existing session/reconnect protocol.
- Make client server URL, room, and mode configuration understandable and robust across desktop browsers and devices on the same LAN.
- Add a documented one-command or small-command playtest workflow covering install, content/build checks, server start, client start, host address discovery, and joining from another device.
- Harden LAN-critical connection behavior: session establishment, reconnect, socket replacement, stale credentials, room-full responses, malformed messages, and server restart recovery.
- Improve operator-facing diagnostics for startup configuration, bound/advertised endpoints, room lifecycle, player/session failures, disconnects, and common client connection failures without logging credentials or hidden battle data.
- Provide representative multi-device integration and browser-facing tests, with deterministic collaborators for time, sockets, identity, and room state.
- Add a compact playtest fixture/content setup so PvP and co-op can be started consistently without requiring production content, accounts, matchmaking, or deployment infrastructure.
- Preserve and extend `pnpm verify`, the import-direction rules, authoritative server boundary, hidden-information redaction, and deterministic replay guarantees.

## Out of Scope

- Public internet exposure, DNS, TLS certificates, reverse proxies, cloud hosting, NAT traversal, port forwarding, IPv6/internet compatibility guarantees, or production deployment.
- Matchmaking queues, public lobbies, accounts, durable identity, persistent rooms, cross-process recovery, horizontal scaling, or service discovery beyond the local network.
- Competitive ranking, telemetry platforms, moderation, social features, parties, spectators, chat, or production authentication.
- Changes to card rules, balance, AI policy, mode rules, deckbuilding, card authoring, or the authoritative Room/BattleSession architecture.
- Client-side prediction, lockstep simulation, exposing the battle seed, or weakening per-seat views and event redaction.
- A broad visual redesign; only connection, room-entry, waiting, error, and reconnect states needed for a LAN playtest are included.
- Treating a LAN playtest as evidence that the system is production-ready. Production networking is a later milestone informed by this work.

## Success Criteria

- [ ] From a clean checkout, the documented workflow starts the server and client with commands that are understandable to the host and fellow LAN players.
- [ ] A host can discover the correct LAN address and share a usable browser URL or connection instructions; another device on the same network can reach the client and WebSocket server without source changes.
- [ ] Two players can join the same direct room in the supported co-op or PvP mode, receive the correct seats and authoritative updates, and complete a representative battle.
- [ ] A player can establish/resume a session, disconnect temporarily, reconnect to the same room seat, and recover the current authoritative snapshot without hidden information leakage.
- [ ] Room-full, wrong-mode, invalid-room, stale-session, malformed-message, unavailable-server, and server-restart cases produce actionable client behavior and safe server diagnostics.
- [ ] Repeated joins, reconnects, stale socket closes, and timer/disconnect races do not duplicate seats, orphan ownership, or mutate battle state incorrectly.
- [ ] LAN-critical behavior is covered by automated protocol, room-runtime, integration, and client tests; tests do not require sleeping, real credentials, or multiple real machines.
- [ ] `pnpm verify` passes, and the playtest instructions state clearly which guarantees are LAN-only and which production concerns remain deferred.
- [ ] A small manual acceptance checklist can be completed by at least two browsers/devices on one LAN, including co-op or PvP play, reconnect, and a clean restart/rejoin path.

## Sub-features / Phases

| #   | Name                                     | Description                                                                                                                                                                        | Size   |
| --- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | LAN endpoint and startup contract        | Define bind host, port, client origin/server URL configuration, LAN address discovery, and startup diagnostics without making production deployment promises.                      | medium |
| 2   | Direct room entry and playtest bootstrap | Provide a clear host/join flow for room ID, mode, session establishment, waiting state, and transition into the existing battle client.                                            | medium |
| 3   | Connection and ownership hardening       | Exercise and refine reconnect, session expiry, room-full behavior, stale sockets, server restart, malformed input, and safe error recovery at the LAN boundary.                    | large  |
| 4   | Multi-device test harness                | Add deterministic fake-socket/injected-clock integration coverage that models multiple clients, plus a repeatable manual acceptance path for real LAN devices.                     | large  |
| 5   | Playtest diagnostics and fixtures        | Add safe operational logs, representative PvP/co-op fixtures, health/startup checks, and enough state visibility to diagnose a failed playtest without exposing secrets.           | medium |
| 6   | LAN playtest packaging and documentation | Document prerequisites, commands, firewall/browser assumptions, URL formats, known limitations, troubleshooting, and the handoff criteria for a future production-networking epic. | medium |

## Dependencies

**Upstream:**

- [Authoritative Multiplayer Runtime](../completed/authoritative-multiplayer-runtime/epic.md) — rooms, seats, protocol, timers, authoritative updates, reconnect, and browser battle flow.
- [Matchmaking and Player Identity](../completed/matchmaking-and-player-identity/epic.md) — the current server-owned session and ownership boundary. LAN play intentionally uses direct room entry rather than matchmaking.
- [Core Rules Engine](../completed/core-rules-engine/epic.md), [Combat Systems](../completed/combat-systems/epic.md), and [Integrate Card Editor and Art Assets](../completed/integrate-cms-and-art/epic.md).
- `SPEC.md`, `CONTEXT.md`, `ARCHITECTURE.md`, and ADRs 0001–0004.

**Sequencing:** Establish the endpoint/startup contract first, then verify direct room entry on one machine, then harden multi-client ownership and reconnect behavior, and finally run the real-device checklist. Diagnostics and automated multi-client tests should be developed alongside the runtime changes rather than deferred until the end.

**Downstream:** This epic unlocks a useful internal playtest and evidence about gameplay, connection UX, room lifecycle, and failure modes. It informs—but does not implement—the later public networking, matchmaking UX, production deployment, authentication, persistence, and scaling milestones.

## Risks and Assumptions

- **Risk:** A server that appears to work on localhost may still advertise an unusable address or be blocked by the host firewall. Startup output and documentation must distinguish bind address, browser URL, and WebSocket endpoint.
- **Risk:** Browser security policies, mixed-content rules, device isolation, and captive/guest Wi-Fi can make LAN failures look like application bugs. The checklist must identify these environmental limits without adding production infrastructure prematurely.
- **Risk:** Session and room ownership are already cross-cutting. LAN hardening must reuse the existing ownership boundary rather than introduce a second guest or room-token path.
- **Risk:** Logging connection details can accidentally include credentials, room secrets, or private battle state. Diagnostics must be allow-listed and safe by construction.
- **Risk:** Real-device testing can expose timing and reconnect races not visible in unit tests. The multi-client harness and manual checklist should cover abrupt tab closes, delayed messages, duplicate joins, and server restart.
- **Assumption:** Direct room IDs and manually shared LAN URLs are sufficient for the first fellow-player test; queueing and matchmaking are not prerequisites.
- **Assumption:** One Node process, in-memory rooms/sessions, and the existing 8787-style development server remain the intended LAN architecture.
- **Assumption:** The first playtest values reliable connection and battle flow over polished onboarding or production-grade security.

## Further Notes

The recommended next implementation spec is **LAN endpoint and startup contract**. It should settle the exact host/bind behavior, how the Vite client points at a server on another device, what the server prints at startup, and the minimum health/diagnostic surface. Once that is stable, the remaining work can be specified against real LAN connection assumptions rather than guessed deployment behavior.

The principal acceptance boundary is: a developer starts one local server, shares one generated or documented LAN URL, and two other people can reach the same direct room, play a representative battle, and recover from an ordinary disconnect. Anything involving public internet traffic, durable users, or production operations should remain a separate epic.
