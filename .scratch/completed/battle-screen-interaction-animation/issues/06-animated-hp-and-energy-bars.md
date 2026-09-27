# 06: Animated HP and energy bars

**What to build:** Combatant panels show HP and energy as bars whose fill animates to the new value when it changes, instead of snapping.

Today panels show HP and energy as text only and are rebuilt from scratch on every render, so there is nothing to tween from. Prefactor first: add HP and energy bars to the panel (keeping the numeric values readable), and keep each combatant's previously drawn values across renders so a changed value can tween its bar fill from old to new width. First render (no previous value) draws bars at their value with no tween.

Fill tweens use `Konva.Tween` with fixed easing, and must complete comfortably within the event pacing window.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] Each panel shows an HP bar and an energy bar alongside readable values
- [x] A changed HP or energy value animates the bar fill from the previous value to the new one
- [x] Unchanged values and first render draw without tweening
- [x] Bar tweens use `Konva.Tween`; no new animation dependency
- [x] Existing tests still pass
- [ ] Manually verified on the LAN playtest client in a browser

## Comments

- Implemented in `540f216`. Panels only redraw on commit, so bars tween once after a batch's last event, not per event. Input is unlocked during that 0.4s tween. Making bars move per event would need per-event HP/energy tracking in the view-model. Not done here.
