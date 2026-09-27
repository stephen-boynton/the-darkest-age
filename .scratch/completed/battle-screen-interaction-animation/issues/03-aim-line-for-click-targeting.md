# 03: Aim line for click-then-click targeting

**What to build:** While click-then-click targeting is active, a drawn aim line runs from the selected hand card to the valid target currently hovered. It fully replaces the static "Choose a target" text hint — no label is kept alongside it (the battle-over notice still shows as today).

- Targeting gains pointer-move tracking on the Konva stage while `targeting` is active.
- The line snaps to whichever valid target panel is hovered. When nothing valid is hovered it shows the first valid target (or nothing — pick one and keep it consistent).
- The line disappears when targeting ends (target chosen or cancelled).

The snapping choice ("which target does the line point at, given targeting state + hovered panel") is a pure function tested against plain data; how the line is drawn is not tested.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] Selecting a card with several legal targets shows an aim line instead of the targeting hint text
- [x] Hovering a valid target panel snaps the line to it; hovering an invalid panel or empty space falls back to the chosen default
- [x] Line is removed when a target is chosen or targeting is cancelled
- [x] Unit tests cover the snapping function (valid hover, invalid hover, no hover, not targeting)
- [ ] Manually verified on the LAN playtest client in a browser
