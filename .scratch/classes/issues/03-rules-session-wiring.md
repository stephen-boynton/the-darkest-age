# 03: Rules and session wiring for class stats

Type: grilling
Status: resolved
Blocked by: 01

## Question

How do class stats reach the battle?

- What `CombatantSpec` (`src/rules/types.ts`) carries once mode specs name a class. Is the class resolved into flat stats at the content/session boundary, or does rules state hold a class id?
- Per-combatant hand draw in place of the global `HAND_SIZE` (`src/rules/resolve.ts`, `src/rules/battle.ts`), for both the opening hand and the turn-start draw.
- Whether the energy name, class name and images travel through rules state or only through the session view (`src/session/battle-session.ts`) to the client view model.
- Where the stored-only initiative bonus lives so the future turn-order work can find it.

## Answer

Resolved by grilling on 2026-09-27.

**Class → stats is flattened at battle start.** Mode-spec seats and room seats hold a `classId`; room seats also hold a `deckId`. The validated `modeSpecs` stay as class references and aren't pre-resolved, because the lobby can switch a seat's class. One content-side function turns class + seat into a flat `CombatantSpec`:

`{ id, name, team, controller, classId, maxHp, energy, handDraw, deck }`

- The session's `createBattleSession(mode, …)` calls it, and `BattleCatalog` gains `classes`. The room runtime calls it at battle start for its seats (chosen `classId`/`deckId`, including added enemies). `ADDED_ENEMY_STATS` goes away.
- Rules keeps only `createBattleFromSpecs` (flat specs). The rules-level `createBattle(mode, …)` and `BattleFactory.modeSpecs` are removed, and their tests move to the session seam or to flat specs. Rules never imports class content.

**Hand draw is a rules change: draw every turn, discard at turn end.**
- `HAND_SIZE` is removed. `Combatant` gains `handDraw` (next to `maxHp`/`maxEnergy`), copied from the spec.
- At the start of each of its own turns, a combatant draws `handDraw` cards. This replaces `dealEmptyHand` in the `TURN_START` steps and drops the empty-hand condition.
- A new `TURN_END` step, after the status hooks, moves the whole unplayed hand to discard.
- There's no separate opening hand. At battle creation only combatant 0 (who opens in `MAIN`) is dealt `handDraw`, as its turn-1 draw. Everyone else starts with an empty hand until their own turn.
- The `draw` effect is unchanged. Cards drawn mid-turn are discarded at turn end with the rest.

**Presentation travels as an opaque `classId`.** `classId` flows from `CombatantSpec` to `Combatant` to `PublicCombatantView`. The client resolves the class name, `energyName` (default "Energy") and small/large images from its bundled content, as it does card ids. Rules carries `classId` but never reads it, and the session view adds no resolved presentation fields.

**The initiative bonus stays in class content only.** It isn't copied onto `CombatantSpec`/`Combatant`. The future turn-order work reaches it through `classId` and adds a combatant field when it needs one.

**The seat keeps its name.** `Combatant.name` stays the seat's name ("Player", "Pyre", "Enemy N"), and the mode-spec `name` stays required. The class name is separate, and Battle panel class presentation decides whether to show it next to the seat name.

**Glossary:** CONTEXT.md's Class entry now describes the per-turn draw and the turn-end discard.
