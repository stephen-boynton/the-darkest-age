# 19: Animator per-event durations (prefactor)

**What to build:** The battle client's event-batch animator can hold each event for its own duration, instead of one fixed time for every event. Every event still holds 600 ms, so nothing on screen changes yet. Ticket 20 uses this to hold `DieRolled` for 900 ms.

Spec: [Chance cards](../spec.md), Battle client → Timing. Decision: [Chance card face and roll readout](05-card-face-and-roll-readout.md).

**Blocked by:** None (can start immediately).

**Status:** resolved

- [x] The animator takes a per-event duration (e.g. a function of the event) in place of a single `perEventMs`
- [x] The client wires every event to 600 ms, so behaviour is unchanged
- [x] Timing stays injectable on the injected clock
- [x] Animator tests cover a batch with mixed durations, and existing animator tests pass unchanged in intent
- [x] `verify` passes

## Comments

- `EventBatchAnimatorOptions.perEventMs` is replaced by `eventMs: (event: unknown) => number`. An event's hold is the gap after it starts playing, before the next event plays (or, for a batch's final event, before the batch commits). The lead-in before a batch's first event is that first event's own hold (this keeps the old timing exactly when every hold is equal).
- `src/client/main.ts` wires `eventMs: () => EVENT_MS` (600). Ticket 20 changes that to return 900 for `DieRolled`.
- Test harness `makeHarness` in `test/event-batch-animator.test.ts` accepts either a number (fixed hold) or an `(event) => number` function.
