# 04: Aim line during drag

**What to build:** While a card is being dragged (ticket 01), the same aim line from ticket 03 runs from the dragged card to the valid drop target currently hovered, with the same snapping rules, so targeting reads identically in both interaction modes. Valid targets for the line during drag are the card's valid panel drops (from 01's drop resolution); the line clears on drop or when the return tween starts.

Reuse ticket 03's snapping function rather than adding a second one; extend its tests only if the drag case needs new inputs.

**Blocked by:** 01 (Drag-to-play on a combatant panel), 03 (Aim line for click-then-click targeting)

**Status:** ready-for-agent

- [x] Dragging a card shows the aim line, snapping to a hovered valid panel
- [x] Hovering nothing valid mid-drag uses the same fallback as click-mode targeting
- [x] Line clears on drop (valid or invalid)
- [x] Click-mode aim line behaviour is unchanged
- [ ] Manually verified on the LAN playtest client in a browser

## Comments

- Implemented in `bf4a1fd` with the "first valid target" fallback in both modes. Review note: while dragging over empty space the line points at a panel even though dropping there would return the card. Switching drag mode to "nothing" would break the ticket's "same fallback" rule, so this needs a product decision. Every legal target of a multi-target card is still a valid drop, as in ticket 01, which contradicts spec.md.
