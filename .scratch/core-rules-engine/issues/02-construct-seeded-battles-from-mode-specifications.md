# 02: Construct seeded battles from mode specifications

**What to build:** A caller can construct any supported game mode from a seed and receive an initial battle state with combatants, teams, energy, decks, turn order, and deterministically shuffled cards.

**Blocked by:** 01: Validated content catalog and rules contracts

**Status:** ready-for-agent

- [x] `pve`, `coop`, and `pvp` construct the expected combatants, teams, controllers, stats, and deck assignments.
- [x] The initial state starts at the correct phase, active combatant, turn number, and energy values.
- [x] Decks are shuffled with the seeded battle RNG in specification order.
- [x] The same mode and seed produce byte-identical initial states and identical RNG state.
