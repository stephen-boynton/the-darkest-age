# 04: Synergy-strip view-model

**What to build:** A view-model function computing the synergy strip's data exactly as `renderSynergyStrip` does today: for each synergy slot, whether it's empty, and for filled slots, the owner's name, the staged card's name and colour, and the computed expiry turn (`stagedTurn + card.synergy.expiresAfterTurn`). `renderSynergyStrip` consumes this output to build the same DOM strip rather than computing it inline.

**Blocked by:** 01 (Turn-state and end-turn-availability view-model) — reuses the view-model module and `commit()` wiring.

**Status:** done

- [x] A view-model function returns, for each of `BattleView.synergySlots`, either an empty-slot marker or `{ ownerName, cardName, colour, expiryTurn }`, matching today's `renderSynergyStrip` computation exactly.
- [x] `renderSynergyStrip` builds the synergy-strip DOM from this view-model output.
- [x] `test/battle-screen.test.ts`'s synergy-strip assertions are rewritten to call the view-model function directly and assert on its return value.
- [x] `pnpm test` passes with the synergy strip visually unchanged.
