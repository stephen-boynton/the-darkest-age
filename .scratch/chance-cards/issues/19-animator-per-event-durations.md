# 19: Animator per-event durations (prefactor)

**What to build:** The battle client's event-batch animator can hold each event for its own duration, instead of one fixed time for every event. Every event still holds 600 ms, so nothing on screen changes yet. Ticket 20 uses this to hold `DieRolled` for 900 ms.

Spec: [Chance cards](../spec.md), Battle client → Timing. Decision: [Chance card face and roll readout](05-card-face-and-roll-readout.md).

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] The animator takes a per-event duration (e.g. a function of the event) in place of a single `perEventMs`
- [ ] The client wires every event to 600 ms, so behaviour is unchanged
- [ ] Timing stays injectable on the injected clock
- [ ] Animator tests cover a batch with mixed durations, and existing animator tests pass unchanged in intent
- [ ] `verify` passes
