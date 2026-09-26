# 09: Per-combatant decks in battle creation

**What to build:** A battle can be created with a chosen deck for each combatant instead of the one its mode spec names. Nothing player-facing changes yet: the room runtime passes each seat's mode-spec default. This is the seam deck selection (ticket 14) plugs into. See spec "Rules and Session: per-combatant decks".

**Blocked by:** 08 (Canonical deck metadata)

**Status:** ready-for-agent

- [ ] `createBattleSession(mode, seed, catalog, cards, deckIds)` takes one deck id per combatant index; `createBattle` deals combatant `i` from `deckIds[i]`'s `.cards`
- [ ] Mode specs remain the source of stats, teams, and controllers
- [ ] `createBattle` still throws on an unknown deck id (guard only)
- [ ] The room runtime passes mode-spec default deck ids; its test-only session factory option takes deck ids too
- [ ] Tests: each combatant is dealt from its chosen deck; same seed + same decks is byte-identical; replay still holds
- [ ] `pnpm verify` passes
