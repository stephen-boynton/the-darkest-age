# 01: Validated content catalog and rules contracts

**What to build:** The game has validated card definitions, deck definitions, and mode specifications for `pve`, `coop`, and `pvp`; invalid content fails fast at startup. The rules package has the complete domain structures needed for multi-combatant battles.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [ ] Content validation covers required card and effect fields, duplicate IDs, and invalid costs.
- [ ] All referenced cards and decks resolve, including the supported mode specifications.
- [ ] Rules structures represent teams, living state, RNG state, target indices, winner teams, and required battle events.
- [ ] Deterministic restrictions for rules and session code forbid uncontrolled randomness, wall-clock time, and timers.

## Answer

Implemented in commits 567a04f and 030d4f4.

- `src/content/data/cards.json` + `decks.json`: shipped JSON content (coop_skirmish matches SPEC; shared_skirmish placeholder; adds fire_strike).
- `src/content/catalog.ts`: loadContentCatalog() fails fast — required card/effect fields, duplicate ids, invalid costs, deck→card refs, and pve/coop/pvp mode specs (unique combatant ids, positive hp/energy, resolvable decks). Frozen readonly catalog cached after first load.
- Rules contracts (team, alive, rngState, targetIndex, winnerTeam, 9 battle events) pinned by exhaustive-switch test in test/content.test.ts.
- eslint: src/rules/** and src/session/** forbid Math.random, Date, timers, and Promise construction.
- 17/17 tests pass; tsc and eslint clean; code-review (two axes) run with findings addressed.
