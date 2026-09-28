# 01: AI profile in battle state (`rules` profile)

**What to build:** The tracer bullet for **AI profile**. How an AI seat plays is now a named setting carried on the combatant in the battle state, and today's pass order becomes the `rules` profile. Nothing plays differently yet. This ticket only adds the setting and runs today's behaviour through it.

- **Battle state:** `CombatantSpec` and `Combatant` gain an optional `aiProfile` (a profile id string). Battle creation copies it from the spec. Human seats ignore it.
- **Content:** mode-spec seats and the added-enemy default may name a profile, and class-to-spec flattening copies the seat's profile through. Classes don't carry a profile: how a seat plays is a seat or encounter choice.
- **Profile table:** Rules holds a closed, named table of profile data. It has one entry for now, `rules`, whose search kind is pass order. Later tickets add a node budget and scoring weights to each entry. An absent `aiProfile` means `rules` for now (ticket 07 switches the default to `planner`).
- **Policy:** `chooseEnemyIntent(state, cards, config)` keeps its signature. It reads the profile from the active combatant and dispatches on the profile's search kind.
- **Validation:** an unknown profile id is an error at battle construction, consistent with how unknown class ids fail.
- **Replay:** because the profile lives in the battle state, `replay(initial, cards, intents)` rebuilds AI behaviour with no new input, and nothing is added to the intent log.
- **Docs:** CONTEXT.md gains **AI profile**.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] `CombatantSpec` and `Combatant` carry an optional `aiProfile`, copied through by battle creation and by class-to-spec flattening
- [x] Mode-spec seats and the added-enemy default can name a profile, and content validation rejects an unknown one
- [x] Battle construction throws on an unknown profile id (tested)
- [x] The profile table exists in Rules with a `rules` entry, and an absent profile resolves to `rules`
- [x] `chooseEnemyIntent` keeps its signature and dispatches on the active combatant's profile
- [x] The existing enemy-policy pass-order tests pass unchanged, now described as the `rules` profile
- [x] Existing replay tests pass
- [x] CONTEXT.md defines **AI profile**
