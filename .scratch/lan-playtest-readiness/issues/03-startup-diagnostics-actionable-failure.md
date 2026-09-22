# 03: Startup diagnostics and actionable failure for the dev server

**What to build:** The development server binds according to the effective configuration (LAN-capable default, explicit loopback override) and prints concise structured startup diagnostics a host can read from a terminal and copy to players: effective listening address, port, browser URL, WebSocket endpoint, an explicit loopback-only vs LAN-accessible distinction, and the development-only limitations banner (process-local sessions, restart loses ownership, no production guarantees). Occupied ports and bind failures produce actionable messages ("choose another port / stop the conflicting process") and non-successful startup, before players attempt to connect.

**Blocked by:**
- 01: Server endpoint configuration seam (normalization + validation)

**Status:** resolved

- [x] The server binds per the effective configuration and startup output shows effective listening address, port, browser URL, and WebSocket endpoint.
- [x] Startup output explicitly distinguishes loopback-only access from LAN-accessible access.
- [x] Startup output identifies the active development-only limitations (process-local sessions, restart loss, no TLS/auth/persistence/scaling promises).
- [x] Startup failures (occupied port, unusable bind value) fail with an actionable message and non-successful process startup.
- [x] Listener/server behavior is exercised through injected listener or server factories; tests do not depend on the machine's real network interfaces or ephemeral addresses.
- [x] Diagnostics never log credentials, tokens, hidden battle data, or other secrets; existing safe ownership-signal rules remain in force.
- [x] The server entrypoint stays thin: endpoint discovery, normalization, and diagnostics live in testable boundary logic, not in room lifecycle code.

## Comments

- Implemented two seams, both TDD red→green: `src/server/startup-diagnostics.ts` (pure: `buildStartupBanner(endpoint)` line banner — effective `host:port`, browser URL, ws URL, explicit `LAN-accessible` vs `loopback only` statement, dev-limitations lines; `formatStartupFailure(kind, error)` for `config`/`bind`/`runtime` failures — occupied ports (`EADDRINUSE`) point at stopping the conflicting process or choosing another `TDA_PORT`/`PORT`) and `src/server/bootstrap.ts` (`startDevServer(deps)` with injected listener factory, ws transport factory, runtime factory, and `out`/`err`/`exit` sinks; `productionDeps` supplies the real node/ws collaborators). `src/server/index.ts` is now a thin entrypoint. Config errors exit 1 before any listener opens; occupied-port/bind errors exit 1 with an actionable message; runtime-init failures keep the listener up so `GET /health` answers a JSON 503 and ws connections are refused (1013). LAN advertise discovery (`pickLanAdvertiseHost`, pure over injected interface candidates) injects the machine's LAN IPv4 address into advertised browser/ws URLs while the effective bind stays the configured host — live run prints `listening on 0.0.0.0:8787 (LAN-accessible)`, `browser URL: http://192.168.1.229:8787`, `ws://192.168.1.229:8787/ws`. Tests (`test/bootstrap.test.ts`, `test/startup-diagnostics.test.ts`) use fake factories and fixed interface candidate lists — no real bindings or machine interfaces. Banner/failure text verified free of credential/token/secret/deck/seed vocabulary. Full suite green (347 tests), `pnpm verify`-equivalent typecheck+lint clean, live smoke-tested including a second instance on an occupied port (exit 1, actionable message).
