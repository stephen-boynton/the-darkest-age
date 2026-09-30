# 03: Turn planner tracer (`planner` profile)

**What to build:** The tracer bullet for **Turn planner**. A new `planner` profile plans the rest of its turn before acting. It considers every way to play out the turn, scores the state each plan leaves at its own end of turn, and plays the first step of the best plan. It re-plans on every call, so it holds no plan state between calls.

- **Candidate plays:** from the active combatant's current state, each card × available row × valid target from `computeValidActions`, plus `END_TURN`. Each is applied through `resolve`. The planner reaches decisions only through these two, so it can never attempt an illegal play.
- **Expansion:** expand until `END_TURN` or the battle ends. The leaf is the planner's own `END_TURN`, scored before the rules process other combatants' turns.
- **Scoring (this ticket's subset):** lexicographic first: battle won beats battle not lost, which beats battle lost. Beneath that is a weighted sum of enemy team HP lost, own team HP preserved and enemies killed. Weights live in the profile entry. Ticket 06 adds the remaining terms.
- **Ties:** break by a stable order: lowest card index, then action row before synergy, then lowest target index.
- **Selection:** `planner` is a selectable profile, but the default stays `rules` until ticket 07.
- **Scope:** there's no node budget yet (ticket 05), so tests use small hand-picked states. The planner plans on the real state for now, and ticket 04 adds the belief state.
- **Docs:** CONTEXT.md gains **Turn planner**.

**Blocked by:** 01 (AI profile in battle state)

**Status:** resolved

- [x] A `planner` entry exists in the profile table, and a combatant naming it is driven by the turn planner
- [x] Scenario test: it takes a lethal play over a bigger non-lethal one
- [x] Scenario test: it targets the enemy it can kill rather than the first one
- [x] Scenario test: it chooses defend when the only alternative leaves it dead
- [x] Every intent it returns is accepted by the session, across many generated states
- [x] It returns the same intent for the same state and profile
- [x] Tests drive `chooseEnemyIntent` only and don't assert on search internals or specific weights
- [x] CONTEXT.md defines **Turn planner**
