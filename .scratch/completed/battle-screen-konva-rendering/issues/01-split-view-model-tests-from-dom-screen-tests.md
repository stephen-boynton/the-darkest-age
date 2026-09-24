# 01: Split view-model tests from DOM screen tests

**What to build:** A prefactor with no behaviour change. The battle-screen test file today mixes pure view-model tests (turn state, combatant panels, last-played cards, synergy slots, hand cards, targeting transitions, visual-effect requests) with jsdom tests that drive `createBattleScreen`. Once the screen imports Konva, that file may stop loading under `node:test` + jsdom, taking the view-model coverage with it. Move every test that only exercises the view-model into its own test file that imports nothing from the battle screen, leaving a DOM-screen test file that later tickets shrink and finally delete.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] Every view-model test lives in a file that imports only the view-model module (plus shared fixtures/content), never the battle screen
- [x] The remaining DOM-screen test file holds only tests that construct the battle screen
- [x] Test count is unchanged; no assertions weakened or dropped
- [x] `pnpm test`, `pnpm run build`, `pnpm run lint` clean
