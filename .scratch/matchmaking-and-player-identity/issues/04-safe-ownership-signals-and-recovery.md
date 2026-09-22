# 04: Add safe ownership enforcement, operational signals, and recovery semantics

**What to build:** Identity/session checks consistently protect Room and future lobby or queue handoff boundaries, while operators can diagnose session and ownership transitions through safe structured signals. The client distinguishes identity failures from Room or battle failures, and the development server clearly communicates that process restart loses in-memory ownership rather than promising persistence.

**Blocked by:** 02: Bind player sessions to authoritative Room ownership; 03: Make session disconnect, reconnect, and expiry transitions deterministic.

**Status:** ready-for-agent

- [ ] Session validation is the single ownership boundary used by Room and the handoff points intended for future lobby, queue, match-assignment, and battle operations; no competing player identity is introduced.
- [ ] Identity failures are distinguishable from Room and battle failures, and the client presents the appropriate recovery path without a visual redesign.
- [ ] Safe structured signals exist for establishment, resume, socket replacement, disconnect, expiry, rejected credential use, and ownership conflicts.
- [ ] Signals contain outcome metadata only and never expose session credentials, other secrets, hidden battle data, or another player's ownership details.
- [ ] Cleanup outcomes explicitly identify the handoff points for later queue detachment and Room-seat release rather than relying on implicit map deletion.
- [ ] Restart behavior is documented and observable as loss of process-local sessions and ownership; no durability or cross-process recovery is implied.
- [ ] Public-boundary observability and recovery tests pass, and the repository's supported `pnpm verify` workflow remains green.
