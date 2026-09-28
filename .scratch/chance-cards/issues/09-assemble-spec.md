# 09: Assemble the Chance cards spec

Type: task
Status: resolved
Blocked by: 01, 02, 04, 05, 06, 07, 08, 10, 11

## Question

Write `.scratch/chance-cards/spec.md` from the resolved tickets, linking each one, and fold in anything that graduated from Not yet specified. Surface any gaps as new tickets rather than deciding them here.

## Answer

Resolved on 2026-09-28. [spec.md](../spec.md) (`Status: ready-for-agent`) is assembled from tickets 01–08, 10 and 11, linking each one, in the repo's spec layout: Problem, Solution, User Stories, Implementation Decisions by seam, Testing Decisions, Out of Scope, Further Notes. Nothing was left in Not yet specified to fold in.

No gaps surfaced, so no new tickets. Checked against the code while assembling:
- The cited seams exist: `resolve`/`RulesConfig`, `perEventMs`, `CenterPlaySlot`/`LastPlayedCards`, `fizzleBrokenCombos`, `presets.ts`, and the named test files.
- `describeEffects` and `describeEvent` live in `src/client/battle-view-model.ts`.
- The poison check is at `src/sim/balance.ts:307`.
