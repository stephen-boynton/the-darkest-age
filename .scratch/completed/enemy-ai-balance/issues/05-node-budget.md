# 05: Node budget, deduplication and width cap

**What to build:** The planner's work is bounded by a node budget, never by time, so every decision stays deterministic and the enemy takes its turn without a noticeable pause.

- **Budget:** a count of `resolve` calls, set in the profile entry.
- **Deduplication:** children that reach the same position are merged by a transposition key. The key covers the actor's hand, energy and synergy slots, and every combatant's hp, block, expiring block and statuses. This way the budget goes to distinct outcomes.
- **Width cap:** when the budget is exhausted, keep only the best-scoring states at each depth (the SabberStone `OptionNode` pattern from the research note), so the planner still returns the first step of the best plan it found.
- **Default budget:** measure the cost per decision on the real reducer with shipped content, then set the default so a decision takes tens of milliseconds on the server. The AI plays inside the human's `submitIntent` call. Record the measurement in the ticket's Comments.
- **Determinism:** no wall-clock budget, no timers, no `Math.random`.

**Blocked by:** 03 (Turn planner tracer)

**Status:** resolved

- [x] The node budget lives in the profile entry and counts `resolve` calls
- [x] Plays that reach the same position are merged before expansion
- [x] Budget test: with a tiny node budget, the planner still returns a legal intent
- [x] The budget is asserted through a counting `resolve` wrapper only if that needs no wider seam (otherwise the Sim smoke run's health counters cover it)
- [x] The default budget is set from a measurement on shipped content, and the measurement is recorded
- [x] Existing planner scenario tests still pass

## Comments

**Budget measurement (2026-09-28).** Measured on the real reducer with shipped content, in the Linux arm64 dev sandbox (Node 22), with `planTurn` called directly:

- Planner-vs-planner battles over 15 seeds each, with no budget cap: the Warden mirror averaged 0.11 ms a decision (p99 0.32 ms, max 2.1 ms), Warden vs Spider Queen 0.08 ms (max 0.34 ms), and coop (Warden + Pyrotechnik vs Queen + two Baby Spiders) 0.26 ms (p99 2.3 ms, max 4.4 ms). With a hand draw of 4, the deduplicated search reaches at most a few hundred positions, so shipped content never hits the budget.
- A search forced past any budget (a 10-card hand, 10 energy, five combatants) costs about 23 µs per node (a `resolve` call plus scoring): 250 nodes take 7 ms, 1000 take 24 ms, 1500 take 35 ms, and 2000 take 46 ms.

That first measurement set the default at 1000 (about 25 ms).

**Remeasured after `resolve` switched from `structuredClone` to a plain-data deep copy (`src/rules/clone.ts`).** Profiling the smoke run's coop matchup showed `structuredClone` taking about 80% of planner time. With the plain copy, a node costs about 12 µs: 1000 nodes take 13 ms, 2000 take 23 ms, and 3000 take 35 ms. The coop planner matchup over 30 seeds went from 2.75 s to 0.83 s.

The default `nodeBudget` is **2000**. That caps a decision at about 23 ms on the server, inside the human's `submitIntent` call, and leaves every shipped decision uncapped.
