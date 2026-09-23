# 07: Visual-effect-request emission from event batches

**What to build:** A view-model function turning a processed event batch (the same `PlayedEvent`/`BattleEvent` data `event-batch-animator.ts` already exposes via `onEventPlayed`) into a sequence of plain-data visual-effect requests — e.g. `{ kind: 'float', text: '+3', slot: X }` for damage/heal-style events, panel-reaction requests, and bar-fill delta requests — replacing `showEvent`'s inline float-text/target-resolution logic. `battle-screen.ts`'s `showEvent` consumes the emitted request sequence to render the same log entries and floats as today, so the future tween layer (next epic) has a well-defined input and this triggering logic stays unit-tested independently of tween playback.

**Blocked by:** 02 (Combatant panel-data view-model) — effect requests address a target by panel/slot, which this ticket's requests reference.

**Status:** ready-for-agent

- [ ] A view-model function accepts a `PlayedEvent` (or a batch of them) and returns a sequence of visual-effect-request records covering, at minimum, the cases `showEvent` handles today: damage dealt (unblocked amount, or a "blocked" marker when fully blocked), and generic positive-amount effects (`+{amount}`), each addressed to the correct target panel/slot.
- [ ] `showEvent` renders its log entry and float span from this function's output rather than computing the float text/target lookup inline.
- [ ] `test/battle-screen.test.ts`'s event-float assertions (full damage, partially blocked, fully blocked, float-clears-on-next-commit) are rewritten to assert on the emitted visual-effect-request sequence directly, not on rendered DOM floats.
- [ ] Tween/animation playback (easing, duration, visual motion) is explicitly not covered by this ticket's tests — only that the correct requests are emitted for a given event.
- [ ] `event-batch-animator.ts`'s fixed-per-event timestep is untouched.
- [ ] `pnpm test` passes with event log/float rendering visually unchanged.
