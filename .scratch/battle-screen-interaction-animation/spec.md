Status: ready-for-agent

## Problem Statement

The battle screen currently supports only click-card → click-target play, with a static text hint (`[data-role="targeting-hint"]`) during targeting, and event playback (`event-batch-animator.ts`) that appears instantly on a fixed timestep with no motion — damage numbers snap into place, HP/energy bars jump to their new value, and panels show no reaction to being hit or healed. Drag-to-play doesn't exist. On a trackpad-driven LAN playtest, drag is the more natural gesture for playing a card, and instant state changes make combat harder to read.

## Solution

Add drag-to-play as a second path into the existing `PLAY_CARD` intent, alongside (not replacing) click-then-click. Dropping a dragged card on a combatant panel plays that card's action row targeting that combatant; dropping on the synergy strip stages its synergy row. A drawn aim line replaces the static text hint, live during both click-mode targeting and drag, snapping to whichever valid target is currently hovered. Floating damage/heal numbers, a brief per-panel reaction, and animated HP/energy bar fills are added as `Konva.Tween`-based feedback tweens, layered on top of `event-batch-animator.ts`'s existing fixed-per-event timestep without changing that timestep's model.

This epic is built last, on top of the `battle-screen-view-model` epic's state layer and the `battle-screen-konva-rendering` epic's node tree — it adds interaction (drag, hit-testing, the aim line) and animation (tweens) to nodes that already exist and are already driven by already-computed view-model data.

## User Stories

1. As a player, I want to drag a card from my hand and drop it on an enemy or ally panel to play it targeting them, so that I have a faster, more natural way to play single-target cards.
2. As a player, I want to drag a card from my hand and drop it on the synergy strip to stage its synergy, so that staging feels as direct as playing an action.
3. As a player, I want click-card → click-target to keep working exactly as it does today, so that I'm not forced to use drag if I don't want to (or can't, on a trackpad).
4. As a player, I want only cards whose action row is currently playable to be draggable at all, so that I don't pick up a card only to have the drag rejected.
5. As a player, I want an invalid drop (dropping somewhere with no valid destination for the card I'm dragging) to animate the card back to my hand, so that a missed drop doesn't feel like an error, just an undone gesture.
6. As a player, I want starting a drag on any card to cancel any in-progress click-then-click targeting, so that the two interaction modes never conflict with each other.
7. As a player, I want a drawn line from my selected/dragged card to the target I'm currently hovering, so that I can see exactly who I'm about to target before committing.
8. As a player, I want that aim line to work the same way whether I'm using click-then-click or drag, so that targeting feels consistent across both interaction modes.
9. As a player, I want the aim line to snap to a valid target as soon as I hover it, and show nothing (or the first valid target) when I'm not hovering anything valid, so that the line always reads as confirmation of a real target, not free-floating aim.
10. As a player, I want a card I'm dragging to visibly lift (slight scale-up, drop-shadow) while I'm dragging it, so that I get clear feedback that the drag registered.
11. As a player, I want floating damage/heal numbers to rise and fade instead of instantly appearing and disappearing, so that combat events are easier to follow.
12. As a player, I want a combatant's panel to visibly react (flash/shake/pulse) when they take damage or are healed, so that I notice what just happened without reading text.
13. As a player, I want HP and energy bars to animate their fill when they change instead of snapping instantly, so that value changes are easier to track.
14. As a player, I want all of this new motion to still play out within each event's existing pacing window, so that event playback doesn't feel slower or out of sync with the event log.
15. As a developer maintaining the battle screen, I want drag-eligibility and the aim line to be driven by the same view-model targeting/playable state the `battle-screen-view-model` epic already computes, so that interaction logic doesn't duplicate state the view-model already owns.
16. As a developer maintaining the battle screen, I want all three feedback tween use-cases (floats, panel reaction, bar fills) implemented with the same `Konva.Tween` primitive, so that no second animation library needs to be introduced or maintained.
17. As a developer maintaining the battle screen, I want `event-batch-animator.ts`'s fixed-per-event-timestep model left structurally unchanged, so that its deterministic, rendering-agnostic boundary isn't broken by coupling it to tween durations.

## Implementation Decisions

- **Drag-to-play.** Drop destination decides the row: dropping on a combatant panel plays the action row targeting that combatant (single-target cards submit immediately on drop). Multi-target action cards are not drag-playable — drag is a one-shot gesture matching a single-target drop only; multi-target cards fall back to click-then-click, which already handles picking among several legal targets. Dropping on the synergy strip stages the synergy row (no target).
- **Drag-eligibility.** A card is drag-eligible exactly when its action row is currently playable (mirrors today's `isRowAvailable`). Ineligible cards are `draggable: false` from the start — never liftable and then rejected, matching how row buttons are simply disabled today.
- **Invalid drop.** Dropping anywhere without a valid destination for the dragged card's row triggers a return tween (card animates back to its hand slot) — no intent is submitted, no error toast is shown.
- **Drag/click state sharing.** Starting a drag on any card first cancels any in-progress click-then-click targeting (same rule as "click elsewhere cancels," now also triggered by drag-start). No guard is needed in the other direction — a drag gesture captures pointer input until drop/release, so a stray click can't land mid-drag.
- **Aim line.** Fully replaces the text hint (`[data-role="targeting-hint"]`); no persistent label is kept alongside it. Live during both click-then-click targeting and drag-to-play — click-mode targeting gains pointer-move tracking while `targeting` is active, using the same Konva stage pointer events already available for hit-testing. Snaps to whichever valid target is currently hovered; shows nothing (or the first valid target) when hovering nothing valid.
- **Drag visual affordance.** While dragging, the card scales up slightly (~1.05×) with a soft drop-shadow, returning to normal on drop or on the return tween's completion.
- **Feedback tweens (v1, ship all three together, one primitive):**
  1. Floating damage/heal numbers rise and fade, replacing today's instant-append `<span data-role="float">` equivalent.
  2. A brief per-combatant-panel reaction (flash/shake/pulse; exact motion left to implementation) on taking damage/healing.
  3. HP/energy bars animate their fill instead of snapping on commit.
  All three are implemented as `Konva.Tween`/`Konva.Animation` property tweens (position/opacity/fill-width, fixed easing, no timeline sequencing or physics) — no separate animation library (GSAP, Motion One, etc.) is introduced.
- **`event-batch-animator.ts` stays as-is structurally.** `perEventMs` continues to gate when the next event starts; each event's feedback tween must comfortably finish within that window. Tuning `perEventMs` so it comfortably exceeds tween duration is an implementation-time adjustment, not an architecture change.
- This epic consumes the view-model's targeting/playable state and visual-effect-request output (from the `battle-screen-view-model` epic) and the node tree built by the `battle-screen-konva-rendering` epic; it adds `draggable`, drop hit-testing, the aim-line node, and tween playback on top of that existing tree rather than replacing it.

## Testing Decisions

- Good tests here assert on the *triggering* logic — what visual-effect-request or drag-outcome a given input/event produces — never on actual tween playback (easing, duration, motion), which stays an untested rendering concern per [Testing and accessibility strategy](../battle-screen-ui-overhaul/issues/04-testing-and-accessibility-strategy.md).
- Drag-eligibility, drop-destination-to-row mapping, and drag/click state-cancellation rules are testable against the view-model layer's plain data (drag-eligible cards, valid-drop targets) without needing Konva or a real drag gesture — same pattern as the `battle-screen-view-model` epic's existing tests.
- The aim-line's target-snapping logic (which target is "currently hovered/valid") is testable as a pure function of targeting state + hover position, independent of how the line is actually drawn.
- Feedback tween *requests* (the `{ kind: 'float', ... }`-shaped data emitted per event) are already covered by the `battle-screen-view-model` epic's tests; this epic does not need to re-test that emission, only that a request, once received, starts the expected `Konva.Tween` — and even that wiring is expected to be thin enough that it may reasonably be left to manual verification rather than a new automated test, consistent with the rendering layer's untested status.
- Manual verification (LAN playtest client in a real browser) covers: drag-to-play on a combatant panel and on the synergy strip, invalid-drop return-tween, click-then-click still working, the aim line in both modes, and all three feedback tweens firing within their event's pacing window.

## Out of Scope

- Computing turn/targeting/panel/hand state — covered by the `battle-screen-view-model` epic.
- The Konva node tree, region layout, and card-art loading — covered by the `battle-screen-konva-rendering` epic.
- Multi-target drag-to-play — multi-target action cards stay click-then-click only.
- Any change to `event-batch-animator.ts`'s fixed-timestep model itself (only its `perEventMs` constant may need implementation-time tuning).
- A separate animation library (GSAP, Motion One, etc.) — explicitly rejected; `Konva.Tween` covers all v1 use-cases.
- Accessibility affordances — explicitly out of scope for the whole rewrite per [ADR 0005](../../docs/adr/0005-konva-canvas-rendering-for-battle-screen.md).
- Exact tween durations/easing curves — left to implementation per the map's "Not yet specified" list.

## Further Notes

- This is the third and last of three sequenced epics from the `battle-screen-ui-overhaul` map's build order: `battle-screen-view-model` first, `battle-screen-konva-rendering` second, this epic last. All three land in a single branch/PR per the [migration and rollout plan](../battle-screen-ui-overhaul/issues/05-migration-and-rollout-plan.md) — this spec exists as an independently reviewable unit of work, not a separately shippable increment.
- Source decision: [Interaction and animation layer](../battle-screen-ui-overhaul/issues/03-interaction-and-animation-layer.md), which this epic implements directly.
- With this epic complete, the `battle-screen-ui-overhaul` map's destination is reached; no further epic is expected on that map beyond the already-completed [card art data fix](../battle-screen-ui-overhaul/issues/06-card-art-data-fix.md) and [ADR 0005](../battle-screen-ui-overhaul/issues/07-write-adr-canvas-rendering-decision.md).
