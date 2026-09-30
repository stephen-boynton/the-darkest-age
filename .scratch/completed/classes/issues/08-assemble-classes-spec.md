# 08: Assemble the Classes spec

Type: task
Status: resolved
Blocked by: 07

## Question

Write `.scratch/classes/spec.md`: the implementation-ready Classes spec (the map's destination), assembled from the resolved tickets 01–07.

- Follow the shape of an existing spec (e.g. `.scratch/live-health-bars/spec.md`: Problem Statement, Solution, User Stories, and so on), so it's ready to slice into build tickets.
- Link the tickets rather than restating their reasoning, and call out the Out of scope items from the map.
- Nothing is left to decide. If writing it turns up an open question, raise it as a new ticket rather than deciding it in the spec.

## Answer

Resolved on 2026-09-27. The spec is at [`.scratch/classes/spec.md`](../spec.md). It follows the live-health-bars shape (Problem Statement, Solution, 33 User Stories, Implementation Decisions grouped per ticket with links, Testing Decisions, Out of Scope, Further Notes).

Assembling it turned up two open questions, raised as tickets instead of being decided in the spec:
- [Turn-end discard event](09-turn-end-discard-event.md): whether the turn-end discard emits a `BattleEvent`.
- [Class image placeholder](10-class-image-placeholder.md): what the placeholder actually is, which matters because no class image is served in this effort.

The spec is marked `Status: needs-info`, with "(pending 09)" and "(pending 10)" markers where those answers go. Each ticket folds its answer into the spec when it resolves, and the spec then goes to `ready-for-agent`.
