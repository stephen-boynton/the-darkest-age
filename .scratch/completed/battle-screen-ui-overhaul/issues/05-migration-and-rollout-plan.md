Type: grilling
Status: resolved
Blocked by: 01, 02, 03, 04

## Question

Given the shape of the library choice, rendering architecture, interaction/animation layer, and testing strategy, how does the actual implementation get sequenced: a full rewrite of `battle-screen.ts`/`card-view.ts` in one pass, or an incremental port (e.g. region by region, or behind a flag) that keeps the client playable for LAN playtests throughout?

In scope:
- Whether the DOM version stays runnable in parallel during the port, or is replaced in one commit.
- Order of region migration, if incremental (e.g. panels first, then hand, then interaction/animation on top).
- What "done" looks like for handoff to implementation — this ticket is the last one before the map's destination is reached.

This is deliberately the last epic: it can't be usefully scoped until the other four have answers.

## Answer

Full rewrite in one pass, not an incremental or flagged port. The combined surface (`battle-screen.ts`, `card-view.ts`, `card-art.ts`, `event-batch-animator.ts`, `index.html`) is under 900 lines total; this is a two-person LAN playtest tool with no production users, so a runtime toggle or dual-renderer coexistence is machinery this project doesn't need to earn back. Git history (branch + revert) is the rollback path, not a flag.

Build order within that single pass: view-model layer first (it's testable standalone per the [testing and accessibility strategy](04-testing-and-accessibility-strategy.md) split), then the Konva rendering layer on top of it, then the interaction/animation layer last.

The DOM version is replaced outright in this rewrite, not kept runnable in parallel. No separate manual acceptance checklist is defined here — the testing-strategy ticket already scopes what's automated, and a LAN-playtest smoke check before calling the rewrite shipped is implied project practice, not a new gate this ticket needs to spell out.

"Done" for this ticket (and for the map): a short sequencing note (this answer) is the full handoff — no additional spec or checklist beyond what tickets 01–04 and 07 (ADR) already carry.
