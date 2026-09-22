# 02: Health/readiness endpoint at the HTTP boundary

**What to build:** A minimal HTTP health/readiness surface on the development server with a stable, documented response shape and status behavior: ready vs not-ready outcome plus effective development contract metadata only. It must never expose room contents, player identity, credentials, reconnect tokens, battle views, seeds, deck order, or hidden information, so it is safe to view on a shared LAN. A player or script can verify the process is alive before attempting room entry, so room-entry debugging never happens against an unavailable process.

**Blocked by:**
- 01: Server endpoint configuration seam (normalization + validation)

**Status:** ready-for-agent

- [ ] The health endpoint reports ready/not-ready with a stable, documented body shape and HTTP status behavior that a browser, script, or checklist can verify reliably (stable content type included).
- [ ] The response carries effective development contract metadata only — no room, session, credential, ownership, or battle information.
- [ ] Not-ready outcomes are represented (e.g. runtime not initialized), not just happy-path 200s.
- [ ] Tests cover ready and not-ready outcomes, shape/status/content type, safe fields only, and absence of room/session/battle data.
