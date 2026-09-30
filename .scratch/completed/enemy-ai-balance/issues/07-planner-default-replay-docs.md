# 07: Planner becomes the default, plus replay and docs

**What to build:** Shipped enemies get the turn planner. An absent `aiProfile` now means `planner`, so added enemies and mode-spec AI seats play with it and need no extra setup. Replay stays byte-identical under every profile, and the docs record the decisions.

- **Default:** an absent `aiProfile` resolves to `planner`. The `rules` profile stays available as the weak baseline.
- **Replay:** add a replay case where AI seats use `planner`, and a pvp case where both seats are AI with different profiles. Each must replay byte-identically from the initial state and the human intent log. Prior art is the replay equality tests and the full-battle driver helper.
- **ADR:** a new ADR records three decisions: the AI profile lives in battle state, the AI plans from a belief state, and the AI is budgeted in nodes, never time.
- **SPEC:** the EnemyPolicy section describes profiles. The "EnemyPolicy pass order" checklist item now describes the `rules` profile.

**Blocked by:** 04 (Belief state), 05 (Node budget, deduplication and width cap), 06 (Full end-of-turn scoring)

**Status:** resolved

- [x] An absent `aiProfile` means `planner`, and existing rooms and modes still start battles
- [x] Replay test: AI seats on `planner` replay byte-identically
- [x] Replay test: pvp with both seats AI on different profiles replays byte-identically
- [x] Existing replay and enemy-policy tests pass (pass-order tests name `rules` explicitly where needed)
- [x] The new ADR is written and listed in CONTEXT.md's ADRs section
- [x] SPEC's EnemyPolicy section describes profiles
