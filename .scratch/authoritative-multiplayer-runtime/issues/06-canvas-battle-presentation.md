# 06: Render and interact with the complete battle canvas

**What to build:** A playable canvas presentation that renders the committed authoritative view and lets the active player choose valid actions, targets, or end their turn.

**Blocked by:** 04: Build the client connection and intent loop; 05: Add the event-batch animator

**Status:** ready-for-agent

- [ ] The full-window canvas is rendered at device-pixel-ratio resolution and shows the turn number, active combatant, and remaining turn time.
- [ ] Enemy and ally panels show names, HP, block, energy, statuses, and deck/discard counts; the local seat is visibly distinguished.
- [ ] The synergy strip shows each staged slot's owner, card, colour, and expiry turn.
- [ ] The hand shows card names, canonical art, action and synergy costs, and effect summaries; unavailable rows are disabled with their server-provided reasons.
- [ ] Selecting a card enters targeting mode when multiple living enemy targets are valid, sends the selected intent after a target is chosen, and can be cancelled by tapping elsewhere.
- [ ] An end-turn control is available to the active player and submits the authoritative end-turn intent.
- [ ] Event playback renders recent events and floating damage or effect numbers in order, while the committed board changes only after the animator finishes the batch.
- [ ] Input is ignored during animation, and card art continues to use the existing asset-serving boundary with the defined fallback behavior.
- [ ] Presentation tests cover layout data, action availability, targeting and cancellation, event feedback, animation locking, and art fallback.
