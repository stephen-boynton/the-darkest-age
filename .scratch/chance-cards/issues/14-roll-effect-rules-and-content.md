# 14: Roll effect in rules and content

**What to build:** An Action card whose `action` list holds a **Roll** (`{ kind: 'roll', sides, hitsOn, success, failure? }`) plays end to end. At its place in the list, the Roll takes one step from the battle's `rngState`, rolls face `floor(value × sides) + 1`, and hits on face ≥ `hitsOn`. A hit fires `success`. A miss fires `failure`, or nothing when there is no failure branch. Every seat sees a public `DieRolled` event. The play takes one target, chosen at play time, and whichever branch fires uses it. The rules also gain the internal forced-outcome option that the Turn planner (ticket 15) will use.

Spec: [Chance cards](../spec.md), Content and validation, Rules resolution, The `rules` profile. Decision: [Roll effect schema and resolution](01-roll-effect-schema.md) and [The `rules` profile and Roll cards](10-rules-profile-and-roll-cards.md).

**Blocked by:** 13 (HP loss effect and card stop rules).

**Status:** ready-for-agent

- [ ] `roll` is an `Effect` kind: `sides` ∈ {4, 6, 8, 10, 12, 20}, `hitsOn` an integer with 2 ≤ `hitsOn` ≤ `sides`, `success: Effect[]`, and optional `failure: Effect[]`
- [ ] `validateContent` rejects, each with an actionable error and a test:
  - a Roll in a synergy combo effect or fallback;
  - more than one Roll on a card, or a nested Roll;
  - `sides` outside the set, or `hitsOn` not an integer in range;
  - empty `success`, or `failure` present but empty.
- [ ] Branch effects are validated like any other effect (including `loseHp`)
- [ ] Each Roll takes exactly one `nextRandom` step, hit or miss, at its place in the effect list. A test with an earlier Draw that reshuffles shows the chain advanced first.
- [ ] Unconditional effects and the Roll fire strictly in list order (e.g. `[block 3, roll{…}]`)
- [ ] `DieRolled { combatantIndex, cardId, sides, hitsOn, value, success }` is emitted after `CardPlayed` and before the branch's effects
- [ ] `redactEventsForViewer` passes `DieRolled` through unchanged for every seat
- [ ] `aimOf` looks through both branches alongside the unconditional effects, with the existing precedence (enemy beats ally, then nothing)
- [ ] If the chosen target has died by the time a branch fires, that branch's single-target effects fizzle, and the roll still happens and is emitted
- [ ] A Draw in a branch draws normally
- [ ] Energy is spent whatever the result
- [ ] A forced-outcome option on `resolve` (rules-internal, never on the wire) forces success or failure. The forced roll still advances `rngState` by one step and emits `DieRolled` with face = `hitsOn` on a hit and 1 on a miss.
- [ ] Rng-bias test: across many seeds on one die, the observed hit rate is close to the stated odds
- [ ] `rules` profile: with a fixture Chance card, one pass-order test shows it played from the action row at its first valid target, including at low HP where a backfire could kill it (no code change to `passOrderIntent`)
- [ ] `verify` passes
