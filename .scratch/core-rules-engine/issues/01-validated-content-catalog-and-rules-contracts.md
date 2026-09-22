# 01: Validated content catalog and rules contracts

**What to build:** The game has validated card definitions, deck definitions, and mode specifications for `pve`, `coop`, and `pvp`; invalid content fails fast at startup. The rules package has the complete domain structures needed for multi-combatant battles.

**Blocked by:** None (can start immediately)

**Status:** claimed

- [ ] Content validation covers required card and effect fields, duplicate IDs, and invalid costs.
- [ ] All referenced cards and decks resolve, including the supported mode specifications.
- [ ] Rules structures represent teams, living state, RNG state, target indices, winner teams, and required battle events.
- [ ] Deterministic restrictions for rules and session code forbid uncontrolled randomness, wall-clock time, and timers.
