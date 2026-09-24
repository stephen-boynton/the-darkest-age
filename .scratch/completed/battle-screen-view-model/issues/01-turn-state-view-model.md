# 01: Turn-state and end-turn-availability view-model

**What to build:** A view-model module (new file alongside `battle-screen.ts`) that computes, as plain data derived from `BattleView`, the turn header content and end-turn availability that `renderHeader` and `refreshInputEnabled` compute today: whose turn it is, the turn number, remaining time, and whether ending the turn is currently allowed. `battle-screen.ts`'s `commit()` calls this function and its `renderHeader`/end-turn-button logic consume the returned data instead of recomputing it inline, so the DOM rendering keeps working unchanged from the player's perspective throughout this epic. This ticket also establishes the view-model module itself and its wiring point in `commit()`, since every later ticket in this epic adds a computation to the same module and plugs into the same `commit()` call.

**Blocked by:** None (can start immediately).

**Status:** done

- [x] A view-model function computes turn number, active combatant's display name, own-turn/not-own-turn, and end-turn availability, exactly matching today's `renderHeader` text and `refreshInputEnabled`'s end-turn-disabled logic (including the not-this-seat's-turn, not-MAIN-phase, and battle-over cases).
- [x] `commit()` calls this function once per commit; `renderHeader` and the end-turn button's disabled state are driven from its return value rather than reading `BattleView`/`current` directly.
- [x] `test/battle-screen.test.ts`'s turn-header and end-turn-enabled/disabled assertions are rewritten to call the view-model function directly and assert on its return value, with no jsdom queries for this concern.
- [x] `pnpm test` passes with the DOM battle screen still fully playable and visually unchanged.
