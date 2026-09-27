# 01: Drag-to-play on a combatant panel

**What to build:** A player can drag a hand card and drop it on a combatant panel to play its **action** row targeting that combatant, as a second path into the existing `PLAY_CARD` intent alongside click-then-click (which keeps working unchanged).

- **Drag-eligibility:** a card is draggable exactly when its action row is currently playable (same source as the row's `playable` hand-card state). Ineligible cards are never liftable — not lifted-then-rejected.
- **Valid panel drop:** dropping on panel X is valid when X is one of the card's legal targets (`targetIndices`); the drop location resolves the target, so the play submits immediately. A card with no legal targets (untargeted action, e.g. block/draw) is valid only when dropped on the player's own panel, and submits with no target.
- **Invalid drop:** dropping anywhere without a valid destination plays a return tween (`Konva.Tween`) back to the card's hand slot — no intent, no error toast.
- **Drag/click sharing:** starting a drag on any card first cancels any in-progress click-then-click targeting (same rule as "click elsewhere cancels").
- **Lift affordance:** while dragging, the card scales up slightly (~1.05×) with a soft drop-shadow, returning to normal on drop or when the return tween completes.

Drag-eligibility, drop-to-intent resolution, and drag-start cancellation live as pure view-model functions next to the existing targeting transitions, tested against plain data — no Konva or real drag gesture in tests.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] Only cards whose action row is playable are draggable; others cannot be lifted
- [x] Dropping on a legal-target panel submits `PLAY_CARD` (action row, that `targetIndex`)
- [x] An untargeted action card dropped on the player's own panel submits `PLAY_CARD` with no target; dropped on any other panel it returns to hand
- [x] Dropping on a non-target panel or empty space animates the card back to its hand slot and submits nothing
- [x] Starting a drag cancels active click-then-click targeting
- [x] Dragged card shows lift (scale + shadow) and resets after drop/return
- [x] Click-then-click play still works exactly as before
- [x] Unit tests cover drag-eligibility, drop resolution (valid target, untargeted own-panel, invalid), and drag-start cancelling targeting
- [ ] Manually verified on the LAN playtest client in a browser

## Comments

- Implemented in `6d2a784`. Automated checks pass (typecheck, lint, full suite, client build). Manual LAN browser verification still outstanding. A drop on any panel in the card's `targetIndices` is valid (per this ticket), which contradicts spec.md's "multi-target action cards are not drag-playable".
