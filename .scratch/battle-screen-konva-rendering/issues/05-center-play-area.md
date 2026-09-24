# 05: Center play area

**What to build:** A new shared center region shows each combatant's most recently played card, so a round can be followed without hunting across panels. One persistent slot per combatant index, populated purely from the view-model's client-side last-played-card state (fed by `CardPlayed` events during playback) — no new server fields, and the client still never calls the resolver. Each slot is overwritten when that combatant plays a new card, updates as events play (not only on commit), and shows the card via the Konva card-art loader, including its one-shot card-back fallback. Slots for combatants who haven't played yet render empty.

**Blocked by:** 03 (Konva card art + hand region)

**Status:** ready-for-human (manual LAN playtest outstanding)

- [x] Center play area renders on its own layer between the enemy row and the synergy strip
- [x] One slot per combatant index, empty until that combatant plays a card
- [x] A `CardPlayed` event overwrites that combatant's slot as the event plays
- [x] Card art uses the shared Konva loader and degrades to the card back exactly once on failure
- [x] No server/protocol changes
- [ ] Manual: in a LAN playtest (including coop), each combatant's last card shows and is replaced on their next play
- [x] `pnpm test`, `pnpm run build`, `pnpm run lint` clean
