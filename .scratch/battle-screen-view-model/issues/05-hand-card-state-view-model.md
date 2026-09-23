# 05: Hand and card-state view-model (playable/disabled+reason, hover, selected)

**What to build:** A view-model function computing hand contents and per-card state as plain data: for each card in the own seat's hand, its definition, its playable/disabled state and disabled-reason string for each row (action/synergy) — ported from today's `rowButton`/`isRowAvailable` logic against `ValidAction.unavailableReasons` — plus hover and selected state, which don't exist as tracked state today and are new for this epic (needed so the future aim-line and click-then-click flow, and later hover-driven Konva feedback, have a single source of truth). `battle-screen.ts`'s `renderHand` consumes this output to build the same hand DOM rather than computing playable/disabled state inline.

**Blocked by:** 01 (Turn-state and end-turn-availability view-model) — reuses the view-model module and `commit()` wiring.

**Status:** ready-for-agent

- [ ] A view-model function returns, for each hand card, its card definition, per-row (action/synergy) playable/disabled state with the existing disabled-reason strings (`unavailableReasons` values: `battle_over`, `out_of_turn`, `invalid_card_index`, `row_unavailable`, `insufficient_resource`, `invalid_target`, `combo_blocked`), and hover/selected flags with setters/state transitions the rendering layer can call.
- [ ] Hover and selected state are tracked in the view-model (not the DOM) and are independently testable: setting hover/selected on a card updates only that card's state.
- [ ] `renderHand`'s row-button disabled/reason logic reads from this view-model output instead of calling `isRowAvailable` directly.
- [ ] `test/battle-screen.test.ts`'s hand-row and disabled-reason assertions are rewritten to call the view-model function directly and assert on its return value; new tests cover hover/selected state transitions.
- [ ] `pnpm test` passes with hand rendering and disabled affordances visually unchanged.
