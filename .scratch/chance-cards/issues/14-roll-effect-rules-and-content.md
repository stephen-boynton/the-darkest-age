# 14: Roll effect in rules and content

**What to build:** An Action card whose `action` list holds a **Roll** (`{ kind: 'roll', sides, hitsOn, success, failure? }`) plays end to end. At its place in the list, the Roll takes one step from the battle's `rngState`, rolls face `floor(value × sides) + 1`, and hits on face ≥ `hitsOn`. A hit fires `success`. A miss fires `failure`, or nothing when there is no failure branch. Every seat sees a public `DieRolled` event. The play takes one target, chosen at play time, and whichever branch fires uses it. The rules also gain the internal forced-outcome option that the Turn planner (ticket 15) will use.

Spec: [Chance cards](../spec.md), Content and validation, Rules resolution, The `rules` profile. Decision: [Roll effect schema and resolution](01-roll-effect-schema.md) and [The `rules` profile and Roll cards](10-rules-profile-and-roll-cards.md).

**Blocked by:** 13 (HP loss effect and card stop rules).

**Status:** resolved

- [x] `roll` is an `Effect` kind: `sides` ∈ {4, 6, 8, 10, 12, 20}, `hitsOn` an integer with 2 ≤ `hitsOn` ≤ `sides`, `success: Effect[]`, and optional `failure: Effect[]`
- [x] `validateContent` rejects, each with an actionable error and a test:
  - a Roll in a synergy combo effect or fallback;
  - more than one Roll on a card, or a nested Roll;
  - `sides` outside the set, or `hitsOn` not an integer in range;
  - empty `success`, or `failure` present but empty.
- [x] Branch effects are validated like any other effect (including `loseHp`)
- [x] Each Roll takes exactly one `nextRandom` step, hit or miss, at its place in the effect list. A test with an earlier Draw that reshuffles shows the chain advanced first.
- [x] Unconditional effects and the Roll fire strictly in list order (e.g. `[block 3, roll{…}]`)
- [x] `DieRolled { combatantIndex, cardId, sides, hitsOn, value, success }` is emitted after `CardPlayed` and before the branch's effects
- [x] `redactEventsForViewer` passes `DieRolled` through unchanged for every seat
- [x] `aimOf` looks through both branches alongside the unconditional effects, with the existing precedence (enemy beats ally, then nothing)
- [x] If the chosen target has died by the time a branch fires, that branch's single-target effects fizzle, and the roll still happens and is emitted
- [x] A Draw in a branch draws normally
- [x] Energy is spent whatever the result
- [x] A forced-outcome option on `resolve` (rules-internal, never on the wire) forces success or failure. The forced roll still advances `rngState` by one step and emits `DieRolled` with face = `hitsOn` on a hit and 1 on a miss.
- [x] Rng-bias test: across many seeds on one die, the observed hit rate is close to the stated odds
- [x] `rules` profile: with a fixture Chance card, one pass-order test shows it played from the action row at its first valid target, including at low HP where a backfire could kill it (no code change to `passOrderIntent`)
- [x] `verify` passes

## Comments

- **Types** (`src/rules/types.ts`): `Effect` gains `RollEffect` (`{ kind: 'roll'; sides: DieSides; hitsOn; success: Effect[]; failure?: Effect[] }`), plus `RollOutcome = 'success' | 'failure'` and the event `DieRolled { combatantIndex, cardId, sides, hitsOn, value, success }` (`value` is the face).
- **Shared die arithmetic** (`src/rules/roll.ts`, dependency-free, re-exported from `src/rules/index.ts`): `DIE_SIDES` (`[4, 6, 8, 10, 12, 20]`), `DieSides`, `isDieSides(x)`, `isValidHitsOn(sides, hitsOn)` (integer, 2..sides), `hitChance(sides, hitsOn)` = `(sides − hitsOn + 1) / sides`, and `rollFace(value, sides)`. `validateContent` uses these, so ticket 17's editor errors, ticket 18's `statedHitRate` (parse `"d6/4+"`, then `hitChance`) and ticket 20's badge odds should import them rather than re-derive (the editor can import `../../../rules/roll.js` like it already imports `src/content/*`; it's a pure leaf module).
- **Forced outcome (ticket 15's seam)** in `src/rules/resolve.ts`: `resolveForcedRoll(state, intent, cards, outcome, config?, behaviours?)` is `resolve` with the played card's Roll forced. It is a separate export, not a `RulesConfig` field, so nothing that carries a config (sessions, balance matchups) can set it, and `BattleSession`'s `ResolveFn` can't reach it. For a step with no Roll it returns exactly what `resolve` does. The planner can detect a chance play with `rollOf(card)` (the card's action-list Roll, or undefined) on an action-row `PLAY_CARD`, and weight outcomes with `hitChance(roll.sides, roll.hitsOn)`. Both outcomes take the same single rng step, so their `rngState` and deck state match.
- **Resolution:** the Roll is handled in `applyEffect`'s `roll` case only when an action play context (`ActionPlay { cardId, forcedRoll }`) is passed; `rollDie` takes one `nextRandom` step and emits `DieRolled`, then the branch goes through `applyEffects` (so ticket 13's stop rules hold inside the branch, and the outer loop re-checks after the Roll for the card's remaining effects). A branch uses the raw `intent.targetIndex`, so a dead chosen target fizzles `damage`/`poison` (same as a plain action play; `defendOther` keeps today's fall-back-to-first-ally behaviour). A Roll after a battle-deciding effect never rolls (no rng step, no event).
- **`aimOf`** flattens Roll branches alongside the unconditional effects.
- **Validation** (`src/content/catalog.ts`): new placement `'branch'` for branch effects; `validateRoll` rejects synergy placement ("a Roll may appear only in an action list"), nesting ("Rolls can't be nested"), a bad die ("the die must be d4, d6, d8, d10, d12 or d20"), a bad Hit number ("must be an integer between 2 and {sides}"), empty/missing `success`, and a non-list or empty `failure`; `validateEffects` rejects more than one Roll. `RawEffect` gains the Roll fields.
- **Minimal client stubs:** `describeEffect` in `src/client/battle-view-model.ts` reads a Roll as a placeholder `roll d6, 4+` (ticket 20 replaces it with face-range lines). `describeEvent` needed nothing (it isn't exhaustive); the `DieRolled` log line is ticket 20's.
- **Not touched, for ticket 15:** `plan-scoring.ts`'s `expectedTurnDamage` (enemy threat) counts only top-level `damage`/`damageAll` in an action list, so a Roll's success damage adds no enemy threat. Spec says scoring stays unchanged; flagging it in case it matters.
- Tests: `test/roll.test.ts` (resolution, forced outcomes, aim, rng bias, die helpers), `test/content.test.ts` (validation), `test/session-view.test.ts` (redaction), `test/enemy-policy.test.ts` (rules profile pass order).
