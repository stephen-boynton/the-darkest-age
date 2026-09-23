# LAN Endpoint and Startup Contract

**Status:** `ready-for-agent`

## Problem Statement

A developer can run the existing authoritative multiplayer runtime locally, but a LAN playtest still requires implementation knowledge. The server currently has a local development bind and a client with a localhost WebSocket assumption, so a second device cannot reliably reach the browser client and server without manually discovering and changing connection details. Hosts and players also lack a concise startup signal that distinguishes the browser URL, WebSocket endpoint, bind address, and health of the process.

As a result, a group playtest can fail before anyone reaches direct room entry: the server may be bound only to loopback, the shared URL may point at the wrong host, the browser may use the wrong WebSocket origin, or a process/firewall problem may be indistinguishable from a room or battle problem. The first milestone is a bounded LAN endpoint and startup contract, not public hosting or production networking.

## Solution

Provide one explicit, documented LAN startup contract for the development server and browser client. The host can start the stack, see the address that other devices should use, share one usable browser URL or connection instruction, and verify that the HTTP and WebSocket boundary is available before asking players to join a direct room.

The server will bind according to an explicit development configuration suitable for same-LAN access, advertise the effective browser and WebSocket endpoints without exposing secrets, and expose a minimal health/diagnostic response. The client will derive its multiplayer endpoint from the documented configuration or current browser origin rather than requiring a source edit or a hard-coded localhost assumption. The contract will remain intentionally limited to a single development process on a trusted local network.

## User Stories

1. As a playtest host, I want one documented command to start the LAN-playtest server, so that I do not need to understand the server implementation before inviting players.
2. As a playtest host, I want the server to bind to the intended LAN interface by default for this development workflow, so that devices on the same network can reach it.
3. As a playtest host, I want to override the bind host and port explicitly, so that I can adapt the workflow to my machine and local network.
4. As a playtest host, I want startup configuration to reject invalid ports and unusable bind values clearly, so that configuration mistakes are diagnosed before players attempt to connect.
5. As a playtest host, I want startup output to show the listening address, port, browser URL, and WebSocket endpoint, so that I can copy the correct information to fellow players.
6. As a playtest host, I want startup output to distinguish loopback-only access from LAN-accessible access, so that I know whether another device should be expected to connect.
7. As a playtest host, I want startup output to identify the active development-only limitations, so that I do not mistake this workflow for a durable or production deployment.
8. As a LAN player, I want to open a URL supplied by the host on another device, so that I can reach the browser client without checking out the repository or editing source files.
9. As a LAN player, I want the browser client to connect to the same server that served the page when no override is needed, so that hostnames, ports, and WebSocket protocol selection remain consistent.
10. As a LAN player, I want an explicit documented endpoint override when the browser and server are served separately, so that development layouts remain usable without changing application code.
11. As a LAN player, I want the client to use `ws` or `wss` consistently with the page protocol, so that the connection contract does not fail because of a mismatched transport scheme.
12. As a LAN player, I want the client to show a useful connection error when the server is unavailable, so that I can tell an endpoint problem from an invalid room or battle error.
13. As a LAN player, I want a health check to report that the server is running before I establish a player session, so that I can avoid debugging room entry against an unavailable process.
14. As a LAN player, I want health output to be safe to view on a shared LAN, so that it does not reveal credentials, session tokens, hidden battle state, or other secrets.
15. As a playtest host, I want the HTTP health response to have a stable, documented shape and status behavior, so that a browser, script, or troubleshooting checklist can verify it reliably.
16. As a playtest host, I want a WebSocket-level readiness check or an unambiguous connection diagnostic, so that HTTP reachability does not falsely imply that the multiplayer transport is usable.
17. As a playtest host, I want startup failures such as an occupied port to include an actionable message, so that I know how to select another port or stop the conflicting process.
18. As a playtest host, I want the client and server configuration to agree on one effective endpoint, so that a successful page load is not followed by a silent connection to localhost or a different process.
19. As a playtest host, I want the documented workflow to work from a clean checkout with the repository's supported package-manager commands, so that the setup is reproducible for another developer.
20. As a playtest host, I want the instructions to state browser, firewall, and trusted-LAN assumptions, so that local-network restrictions are not confused with application defects.
21. As a playtest host, I want the workflow to preserve direct room entry, so that this milestone improves transport setup without introducing matchmaking or a new lobby requirement.
22. As a playtest host, I want existing PvE, co-op, and PvP mode selection to remain governed by the authoritative runtime, so that endpoint work does not alter battle rules or seat assignment.
23. As a player, I want endpoint failures to leave session and room state untouched, so that retrying after correcting the address cannot duplicate seats or mutate a battle.
24. As a playtest host, I want diagnostics to identify the process and endpoint lifecycle without logging player credentials or hidden information, so that a failed playtest can be investigated safely.
25. As a developer, I want the endpoint contract to be covered by deterministic tests, so that future changes cannot silently restore localhost-only behavior.
26. As a developer, I want the client configuration seam to be testable without a real LAN or browser, so that automated tests remain fast and repeatable.
27. As a developer, I want the server startup and health seam to be testable without binding a real public interface, so that tests do not depend on machine-specific network state.
28. As a playtest host, I want the instructions to say exactly what this milestone does not guarantee, so that LAN success is not interpreted as internet reachability, authentication, persistence, or scaling support.
29. As a future implementer, I want the endpoint contract to leave the existing Room and BattleSession runtime authoritative, so that later hardening can build on one ownership and mutation boundary.
30. As a future implementer, I want a small manual acceptance checklist for two devices on one LAN, so that automated transport tests are complemented by evidence from the actual playtest environment.

## Implementation Decisions

- Scope this spec to the LAN endpoint and startup contract, the first phase of the parent playtest-readiness epic. Direct room bootstrap, reconnect hardening, multi-device runtime coverage, and broader playtest packaging remain follow-on work unless required to prove the endpoint contract.
- Keep the existing RoomRuntime and BattleSession runtime authoritative. Endpoint configuration and diagnostics are adapters around the existing runtime; they must not introduce a second room, identity, seat, or battle state path.
- Define one development server configuration with explicit bind host, port, and effective public/client endpoint values. Configuration may come from environment variables or equivalent supported command-line configuration, but the precedence and defaults must be documented and deterministic.
- Choose a LAN-capable development default while preserving an explicit loopback option for local-only use. The effective bind address, not merely the requested value, is what startup diagnostics report.
- Validate configuration before opening the listener. Invalid port ranges, malformed endpoint values, incompatible protocol combinations, and impossible combinations fail with actionable messages and a non-successful process startup.
- Derive the browser WebSocket endpoint from the served browser origin by default, with a documented override for split client/server development. The client must not require a source edit to replace localhost with the host machine's LAN address.
- Keep room ID, mode, session establishment, reconnect credentials, and reconnect tokens in the existing wire protocol. This spec does not add matchmaking, durable identity, public authentication, or a new room-entry protocol.
- Add a minimal health/readiness surface at the HTTP boundary. It reports process readiness and the effective development contract only; it does not expose room contents, player identity, credentials, battle views, seeds, deck order, or hidden information.
- Make transport diagnostics distinguish at least: server unavailable, HTTP page unavailable, WebSocket endpoint unavailable, and application-level room/identity rejection. Client-facing messages should be actionable but must not expose sensitive server internals.
- Emit concise structured startup and lifecycle diagnostics suitable for a host reading a terminal. Diagnostics include outcome and endpoint metadata, but never credentials, secrets, or hidden battle data. Existing safe ownership-signal rules remain in force.
- Do not promise TLS, reverse proxies, internet traversal, NAT configuration, authentication, persistence, multi-process recovery, scaling, or production observability. The supported boundary is one development server process on a trusted local network.
- Prefer the highest existing seams: server configuration/startup and client endpoint configuration. Use the existing RoomRuntime socket-like seam only for an end-to-end readiness assertion; do not add a lower-level seam solely to make endpoint tests convenient.
- Keep the server entrypoint thin. Endpoint discovery, configuration normalization, and health response behavior should be represented by testable boundary logic rather than embedded in unrelated room lifecycle code.
- Preserve the existing asset-serving boundary and integrated verification workflow. The client URL used for the playtest must continue to serve the browser assets and shared content according to the repository's established asset-serving decisions.

## Testing Decisions

- Tests assert externally observable behavior: effective configuration, startup diagnostics, HTTP status/body, WebSocket URL selection, client connection state, and safe failure behavior. They do not assert private helper structure or implementation-specific environment access.
- Test configuration normalization with representative defaults, explicit LAN host and port, loopback override, split client/server endpoint override, malformed values, invalid port values, and protocol mismatch.
- Test startup diagnostics for a successful listener and for occupied/invalid endpoints using injected listener or server factories rather than relying on a machine's real network interfaces.
- Test the health surface for ready and not-ready outcomes, stable content type/shape, safe fields only, and no room/session/battle information.
- Test client endpoint resolution from the current browser origin and from the explicit override, including correct `ws`/`wss` selection and preservation of room-entry configuration.
- Test client behavior when HTTP or WebSocket connection establishment fails: it must surface a useful connection state and must not send room or battle mutations before transport readiness.
- Add one integration-level test that starts the boundary with injected dependencies, verifies the advertised endpoint contract, connects a socket-like client, and proves that the existing RoomRuntime still receives the normal session/join flow. This is the highest seam that proves the endpoint adapter is wired to the authoritative runtime.
- Reuse the repository's prior art: socket-like fakes, injectable clocks, deterministic runtime fixtures, protocol round-trip tests, client bootstrap tests, and integrated runtime tests. No test should sleep, require real credentials, require multiple real machines, or depend on an ephemeral LAN address.
- Keep the real-device check manual and small: from a clean checkout, start the documented command, open the advertised URL on two browsers/devices on one LAN, verify the health/readiness indication, and confirm that both devices can reach the same server boundary. Completing a representative battle and reconnect path belongs to the parent epic's later acceptance checklist.
- Run `pnpm verify` as the repository-wide gate. The spec is complete only when the focused endpoint/client tests and the existing rules, session, room, client, and card-editor checks all pass.

## Out of Scope

- Public internet hosting, cloud deployment, reverse-proxy configuration, TLS certificates, NAT traversal, VPN setup, or firewall automation.
- Production authentication, durable users, persistent sessions, durable room state, cross-process recovery, matchmaking, queues, social identity, or scaling.
- A new lobby or matchmaking UX; direct room entry remains the supported playtest path.
- Changes to deterministic rules, combat resolution, canonical content, card art, hidden-information redaction, turn timers, seat ownership semantics, or reconnect policy except where an endpoint failure must avoid touching them.
- Guaranteeing that every operating system or browser permits inbound LAN connections; the instructions only explain the supported local assumptions and troubleshooting boundaries.
- End-to-end validation across the public internet or a full production observability/operations stack.
- Completing all parent-epic work for room-full recovery, stale-session races, server restart recovery, malformed-message hardening, multi-device fixtures, or the full co-op/PvP playtest checklist.

## Further Notes

The endpoint contract is the foundation for the remaining LAN playtest work. The intended acceptance boundary is that one host can start one development server, share one generated or documented LAN URL, and have another device reach the browser and WebSocket boundary without a source change. The next specs can then rely on a real, stable connection assumption while exercising direct room entry, session ownership, reconnect, and representative co-op/PvP play.

The development server remains process-local. A restart may lose sessions and seat ownership according to the existing runtime contract; this spec requires that limitation to be visible in the instructions and diagnostics rather than attempting to make restart recovery durable.

The manual checklist should record the host operating system/browser, effective bind address and port, whether the health check succeeded from the second device, and any firewall or browser restriction encountered. That evidence should inform the follow-on connection-and-ownership-hardening spec.
