# 02: Drag-to-stage on the synergy strip

**What to build:** Dropping a dragged hand card on the synergy strip stages that card's **synergy** row (no target). If the card's synergy row is not currently playable, the drop is invalid and the card plays the same return tween as any other invalid drop — no intent, no toast.

Drag-eligibility is unchanged (still gated on the action row, per 01); only the drop destination decides which row is played. The destination-to-row mapping extends ticket 01's pure drop-resolution function and is unit tested.

**Blocked by:** 01 (Drag-to-play on a combatant panel)

**Status:** ready-for-agent

- [x] Dropping on the synergy strip with a playable synergy row submits `PLAY_CARD` with the synergy row and no target
- [x] Dropping on the synergy strip with an unplayable synergy row returns the card to hand and submits nothing
- [x] Unit tests cover synergy-strip drop resolution (playable and unplayable synergy row)
- [ ] Manually verified on the LAN playtest client in a browser
