Type: grilling
Status: resolved
Blocked by: 01

## Question

How do drag-to-play, the drawn targeting line, and tweened effects (floating damage/heal numbers, panel transitions) work against the chosen scene-graph library, and how does the existing click-card → click-target flow survive as a fallback alongside drag?

In scope:
- Drag-and-drop: dragging a hand card onto a combatant node plays it, target inferred from drop location; must coexist with the current click-then-click flow (confirmed as a required fallback, not everyone drags well on a trackpad).
- Targeting line/arrow: drawn from the source card to the hovered/candidate target while in targeting mode, replacing or supplementing today's text hint (`[data-role="targeting-hint"]`).
- Tweening: floating damage/effect numbers and panel-state transitions get real motion instead of the current fixed-pace event playback (`event-batch-animator.ts` plays events on a fixed timestep with no tweening today).
- Whether the chosen library's built-in animation/drag support (if any, per ticket 01's findings) is used directly, or whether a separate animation library (GSAP, Motion One) still adds value on top.

Out of scope: which library (ticket 01), how regions are laid out (ticket 02).

## Answer

**Terminology** (client-presentation vocabulary; doesn't belong in `CONTEXT.md`'s domain glossary):
- **drag-to-play** — dragging a hand card and dropping it on a combatant panel (action row, target inferred from drop) or the synergy strip (synergy row, no target); a second path into the same `PLAY_CARD` intent click-then-click already produces.
- **aim line** — the line drawn from the source card to the currently-hovered valid target.
- **feedback tween** — umbrella term for the v1 tween use-cases; one primitive (`Konva.Tween` on a node property) applied to three targets.
- **return tween** — the invalid-drop behavior: the dragged card animates back to its hand slot.
- **drag-eligible** — a card is drag-eligible exactly when its action row is currently available (today's `isRowAvailable`); ineligible cards are non-draggable (`draggable: false`), not liftable-then-rejected.

**Drag-to-play.** Drop destination decides the row: dropping on a combatant panel plays the **action** row targeting that combatant (single-target cards submit immediately on drop; multi-target cards would need a target already resolved by drop location, so drag is a one-shot gesture matching a single-target drop, not a multi-target picker — multi-target action cards fall back to click-then-click, which already handles picking among several legal targets). Dropping on the synergy strip stages the **synergy** row (no target). A card is **drag-eligible** only when its action row is currently playable (mirrors `isRowAvailable`); ineligible cards are `draggable: false` from the start — never liftable-then-rejected, matching how the row buttons are simply disabled today.

**Invalid drop.** Dropping anywhere without a valid destination for the dragged card's row triggers a **return tween** (card animates back to its hand slot) — no intent submitted, no error toast. This is the single most likely drag outcome to go wrong, so it gets the same motion treatment as every other feedback tween rather than an inconsistent instant snap.

**Drag/click state sharing.** Starting a drag on any card cancels any in-progress click-then-click targeting first (same rule as "click elsewhere cancels," now also triggered by drag-start). The reverse doesn't need a guard: a drag gesture captures pointer input until drop/release, so a stray click on a target panel can't land mid-drag.

**Aim line.** Replaces the text hint (`[data-role="targeting-hint"]`) entirely — the drawn line is the affordance, a persistent label alongside it is clutter with no added clarity. It's live during **both** click-then-click targeting and drag-to-play (click-mode needs pointer-move tracking added while `targeting` is active — cheap, since the Konva stage already gets pointer events for hit-testing). It snaps to whichever valid target the pointer currently hovers, showing nothing (or the first valid target) when hovering nothing valid — it reads as hover-confirmation, not free-aim, since targets are discrete combatants, not continuous space.

**Feedback tween scope (v1, ship all three — same primitive, no reason to phase):**
1. Floating damage/heal numbers rise and fade instead of instantly appearing/disappearing (replaces today's instant-append `<span data-role="float">`).
2. A combatant panel gives a brief reaction to taking damage/healing (flash/shake/pulse — exact motion left to implementation).
3. HP/energy bars animate their fill instead of snapping to the new value on commit.

No separate animation library (GSAP, Motion One) is needed — all three are simple property tweens (position/opacity/fill-width, fixed easing, no timeline sequencing or physics), squarely inside what `Konva.Tween`/`Konva.Animation` already does natively.

**`event-batch-animator.ts`'s fixed-per-event-timestep model is kept as-is.** `perEventMs` still gates when the next event starts; each event's feedback tween just needs to comfortably finish within that window. The animator is deliberately pure, deterministic, and rendering-agnostic today — coupling its timing to tween durations would break that boundary by making it aware of Konva specifics. `perEventMs` tuning (making sure it exceeds tween duration) is an implementation detail, not an architecture change; revisit only if the fixed pace feels wrong once this ticket is implemented.

**Drag visual affordance.** While dragging, the card scales up slightly (~1.05×) with a soft drop-shadow, returning to normal on drop or on the return-tween's completion — the standard "picked up" cue, decided rather than left fully to implementation since the user asked for a bit of polish here specifically.
