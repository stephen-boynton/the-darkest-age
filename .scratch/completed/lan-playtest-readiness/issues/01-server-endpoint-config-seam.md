# 01: Server endpoint configuration seam (normalization + validation)

**What to build:** A pure, testable configuration module that turns environment/CLI input into one effective LAN endpoint contract: bind host, port, and advertised browser and WebSocket endpoints. Invalid ports, malformed endpoint values, and incompatible protocol combinations fail with actionable messages before any listener opens. Defaults choose a LAN-capable bind with an explicit loopback override; configuration precedence and defaults are documented and deterministic. This is the seam the health endpoint, startup diagnostics, and client override documentation all consume.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [x] Configuration resolves a single effective contract (bind host, port, browser URL, WebSocket endpoint) from documented defaults and explicit overrides (env variables or supported CLI configuration), with documented, deterministic precedence.
- [x] Default bind is LAN-capable; an explicit loopback-only option is preserved, and diagnostics will later report the effective bind address, not merely the requested value.
- [x] Invalid port ranges, malformed endpoint values, incompatible protocol combinations (e.g. `wss` on a plain-HTTP dev contract), and impossible combinations are rejected with actionable error messages and a non-successful startup path, all before opening the listener.
- [x] Configuration normalization is a pure, injectable seam — testable without binding any real interface or reading machine-specific network state.
- [x] Tests cover representative defaults, explicit LAN host and port, loopback override, split client/server endpoint override, malformed values, invalid ports, and protocol mismatch.

## Comments

- Implemented `src/server/endpoint-config.ts` (pure `resolveEndpointConfig(env, { advertiseHost? })` + `EndpointConfigError`) and `test/endpoint-config.test.ts` (14 tests). Documented precedence: `TDA_WS_URL` > `TDA_CLIENT_ORIGIN` > `TDA_BIND_HOST` > `TDA_LOOPBACK_ONLY=1` > `TDA_PORT`/`PORT` > defaults (bind `0.0.0.0` LAN-capable, port 8787, plain http dev contract, ws at `/ws`). Split-deployment client origins may legitimately use a different port than the server; ws-URL ports must agree with the resolved server port. `pnpm verify` green. Wiring into the listener/startup path is deliberately left to tickets 02/03 — the entrypoint stays thin.
- Code review (standards + spec sub-agents) findings addressed: ARCHITECTURE.md now lists the module/test and documents the full `TDA_*` env contract and precedence; `TDA_CLIENT_ORIGIN` with a path/query is rejected (origin-only); `TDA_LOOPBACK_ONLY` accepts only the documented `1`; `::1`-style IPv6 literals are accepted by `TDA_BIND_HOST` (making the loopback check consistent); duplicated URL-parse and default-port logic extracted into shared helpers. The startup-path wiring gap (P1) is intentionally deferred to tickets 02/03 per the ticket's scope. `pnpm verify` green.
