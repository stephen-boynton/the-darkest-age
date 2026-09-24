# 02: Combatant panel-data view-model (enemy row + own-status/ally cluster)

**What to build:** Extend the view-model module with per-combatant panel data — HP, energy, block, statuses, deck count, discard count, and own-seat identification — computed from `BattleView.combatants`. Split combatants into the new region model decided in the rendering-architecture ticket (enemy row, up to 4 slots; own-status + ally cluster) rather than today's simpler enemy-vs-ally-by-team split in `renderPanels`. `battle-screen.ts`'s `renderPanels` consumes this view-model output to build the same DOM panels as today, keyed off the new region assignment instead of recomputing the split inline.

**Blocked by:** 01 (Turn-state and end-turn-availability view-model) — reuses the view-model module and `commit()` wiring it establishes.

**Status:** done

- [x] A view-model function returns, for every living combatant, its panel data (name, own/not-own, HP/maxHP, block, energy/maxEnergy, statuses, deck count, discard count) and its assigned region (enemy row slot, or own-status/ally cluster), matching the team-vs-seat split logic `renderPanels` uses today but reshaped into the new region model.
- [x] `renderPanels` builds the enemy and ally/own DOM regions from this view-model output rather than iterating `view.combatants` and computing the split itself.
- [x] `test/battle-screen.test.ts`'s combatant-panel and own-seat-distinction assertions are rewritten to call the view-model function directly and assert on its return value.
- [x] `pnpm test` passes with panel rendering visually unchanged (dead combatants still excluded, own seat still distinguished).
