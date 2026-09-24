# 05: Floating number and panel reaction tweens

**What to build:** Combat events read as motion instead of instant snaps:

- Floating damage/heal numbers (the existing float visual-effect requests) rise and fade out via `Konva.Tween` instead of appearing instantly and sitting until the next redraw.
- The combatant panel a float lands on plays a brief reaction (flash, shake, or pulse — exact motion is an implementation choice) when it takes damage or is healed.

Both use `Konva.Tween`/`Konva.Animation` property tweens only — no other animation library. The event batch animator's fixed per-event timestep model stays structurally unchanged; only `perEventMs` may be tuned so each event's tweens finish comfortably inside its window.

Float-request emission is already covered by existing view-model tests; the tween wiring is a rendering concern and may be verified manually.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] Damage and heal floats rise and fade rather than appearing statically
- [x] The targeted panel visibly reacts on damage and on heal
- [x] Tweens finish within each event's pacing window; `perEventMs` adjusted if needed, animator structure untouched
- [x] No new animation dependency added
- [x] Existing tests still pass
- [ ] Manually verified on the LAN playtest client in a browser
