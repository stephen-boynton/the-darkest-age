# 06: Targeting-mode view-model

**What to build:** A view-model computing targeting mode as plain state transitions: whether targeting is active, the source card/row that triggered it, and the current set of valid targets — replacing today's `targeting` object plus its DOM hint/one-shot-listener management in `selectCard`/`enterTargetingMode`/`chooseTarget`/`cancelTargeting`. The same decision logic (single target submits directly, multiple targets enter targeting mode, choosing an invalid index is rejected) is preserved, just expressed as state transitions a caller can drive without DOM listeners. `battle-screen.ts`'s targeting flow consumes this state to decide when to show the targeting hint and which panels are clickable, rather than managing the state itself.

**Blocked by:** 05 (Hand and card-state view-model) — targeting is entered by selecting a card from the hand model; 02 (Combatant panel-data view-model) — targets are combatants identified via panel data.

**Status:** ready-for-agent

- [ ] A view-model function/state machine exposes `isTargeting`, the source card index/row, and the current valid target indices, and transitions correctly for: selecting a single-target card (submits directly, never enters targeting), selecting a multi-target card (enters targeting mode), choosing a valid target (submits and exits targeting), choosing an invalid target or clicking elsewhere (cancels without submitting).
- [ ] `battle-screen.ts`'s targeting-related DOM code (hint text, one-shot target-panel listeners) is driven from this view-model's state rather than owning `targeting` itself.
- [ ] `test/battle-screen.test.ts`'s targeting-mode assertions (entering/exiting targeting, valid/invalid target selection, single-target direct submit) are rewritten to call the view-model directly and assert on its state/transitions.
- [ ] `pnpm test` passes with targeting behavior unchanged from the player's perspective.
