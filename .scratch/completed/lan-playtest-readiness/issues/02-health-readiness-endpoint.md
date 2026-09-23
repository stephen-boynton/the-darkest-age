# 02: Health/readiness endpoint at the HTTP boundary

**What to build:** A minimal HTTP health/readiness surface on the development server with a stable, documented response shape and status behavior: ready vs not-ready outcome plus effective development contract metadata only. It must never expose room contents, player identity, credentials, reconnect tokens, battle views, seeds, deck order, or hidden information, so it is safe to view on a shared LAN. A player or script can verify the process is alive before attempting room entry, so room-entry debugging never happens against an unavailable process.

**Blocked by:**
- 01: Server endpoint configuration seam (normalization + validation)

**Status:** resolved

- [x] The health endpoint reports ready/not-ready with a stable, documented body shape and HTTP status behavior that a browser, script, or checklist can verify reliably (stable content type included).
- [x] The response carries effective development contract metadata only — no room, session, credential, ownership, or battle information.
- [x] Not-ready outcomes are represented (e.g. runtime not initialized), not just happy-path 200s.
- [x] Tests cover ready and not-ready outcomes, shape/status/content type, safe fields only, and absence of room/session/battle data.

## Comments

- Implemented `src/server/health.ts` (pure seam: `isHealthRequest(method, pathWithQuery)` routing + `buildHealthResponse(HealthState)`) and `test/health.test.ts` (7 tests, TDD red→green). Documented contract: `GET/HEAD /health` or `/healthz`; 200 when ready, 503 when not (with `reason`); content type always `application/json; charset=utf-8`. Body shape `{ service: 'the-darkest-age', ready, endpoint?, reason? }` where `endpoint` is the full effective `EndpointConfig` from the ticket-01 seam — contract metadata only, no room/session/credential/ownership/battle data. Not-ready is real: `src/server/index.ts` starts with `ready: false` ('runtime not initialized'), sets ready only after catalog + runtime init succeed, and keeps the listener up on init failure so probes get a JSON 503 instead of hanging. Config resolution now happens before the listener; `EndpointConfigError` exits with an actionable message before any socket opens. Note: `POST /health` answers 405 (contract is GET/HEAD only). `pnpm verify` green (325 tests). Live smoke-tested with curl (200 + JSON shape, /healthz, 405 for other methods).
- Code review (standards + spec sub-agents) findings addressed: the listener now opens **before** runtime init so a failed init serves a real JSON 503 (`ready:false`, `reason:'runtime not initialized'`) instead of connection-refused — verified live with a simulated init failure; `ready:true` is set only after the runtime constructs; non-GET/HEAD methods on health paths get a JSON 405 instead of falling through to the plain-text 200; `listen` failures exit with an actionable message; ws connections are refused (1013) if the runtime is not yet initialized; removed the unused `HEALTH_CONTENT_TYPE` export and the redundant `'endpoint' in` guard, and fixed the HEAD-body comment drift. `pnpm verify` green (325 tests).
