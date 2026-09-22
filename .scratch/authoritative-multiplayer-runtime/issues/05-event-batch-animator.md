# 05: Add the event-batch animator

**What to build:** A pure presentation animator that turns authoritative update batches into ordered visual playback while preserving the server's view as the only committed battle state.

**Blocked by:** 03: Route authoritative intents through the room runtime

**Status:** ready-for-agent

- [ ] An update with events queues one batch and plays its events in order using fixed, injectable per-event timing.
- [ ] The authoritative view is committed only after the final event in the batch has finished playing.
- [ ] Input is reported as locked while a batch is animating and becomes available only after the batch commits.
- [ ] An update with no events, including a reconnect snapshot, commits immediately and produces no fake animation.
- [ ] Event playback exposes enough information for an event log and temporary damage or effect feedback without mutating or simulating battle state.
- [ ] Pure tests cover ordering, commit timing, empty batches, input locking, and successive queued updates.
