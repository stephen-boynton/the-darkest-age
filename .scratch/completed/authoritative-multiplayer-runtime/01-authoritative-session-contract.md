# 01: Complete the authoritative Session contract

**What to build:** A headless battle session that can run the complete authoritative battle flow and expose safe, seat-specific state for transport and replay.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] A session advances automatically through turn-start and turn-end phases with a guard against non-terminating phase loops, reaches battle-over correctly, and refreshes valid actions for the active human seat after every state change.
- [x] AI combatants resolve synchronously through the existing Session and Rules seams, without sockets, timers, or duplicated card/rules validation.
- [x] A per-seat allow-list view exposes public combat state and synergy information, exposes the viewer's own hand, represents other hands only by count, exposes deck counts rather than deck order, and never exposes the seed or RNG state.
- [x] Session-produced events preserve full replay data while providing seat-aware draw redaction for each viewer.
- [x] Accepted human intents are recorded with their combatant, and replaying the same initial battle and intent log produces byte-identical state and events.
- [x] Headless tests cover session orchestration, views, valid-action refresh, battle completion, AI advancement, redaction, and deterministic replay through externally observable results.
