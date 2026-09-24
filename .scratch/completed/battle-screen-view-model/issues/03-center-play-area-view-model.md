# 03: Center-play-area last-played-card tracking

**What to build:** New client-side event-history state (not a port of existing logic) tracking, per combatant, the most recently played card — derived purely from `CardPlayed` events as they're processed, with no new server data. Expose it as plain data (combatant index → card id, overwritten on each new `CardPlayed` for that combatant) so the Konva rendering epic's center-play-area region can consume it directly instead of re-deriving it from raw event history.

**Blocked by:** 02 (Combatant panel-data view-model) — this is additional per-combatant state that belongs alongside the panel-data output the rendering layer will consume together.

**Status:** done

- [x] A view-model function/state tracker accepts the event stream `event-batch-animator.ts` already exposes (via `onEventPlayed`/`PlayedEvent`) and, on each `CardPlayed` event, records the played card id against that combatant's index, overwriting any prior entry for that combatant.
- [x] The tracked state is exposed as part of the view-model's combined output (e.g. alongside panel data from ticket 02) so a consumer can read "last played card per combatant" without touching raw events itself.
- [x] This ticket does not render anything — no DOM element currently shows this data; it's covered by unit tests feeding a sequence of `PlayedEvent`s and asserting on the tracked state.
- [x] `event-batch-animator.ts`'s timing/pacing model is untouched; this ticket only reads the events it already emits.
- [x] `pnpm test` passes.
