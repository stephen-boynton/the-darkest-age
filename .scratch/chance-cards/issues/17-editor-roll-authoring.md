# 17: Editor Roll and Lose HP authoring

**What to build:** A designer can author a Chance card in the card editor without hand-editing JSON:
- They add a Roll item to an Action card's effect list and pick its die size, Hit number, success list and an optional failure list.
- The editor shows the odds next to the Hit number.
- "Lose HP" is a new effect type.
- Invalid Rolls show the same rules `validateContent` enforces, as field errors at the right place.
- Unticking the failure branch or shrinking the die never throws away what the designer typed.

Spec: [Chance cards](../spec.md), Card editor. Decision: [Card-editor authoring for Roll](06-editor-roll-authoring.md).

**Blocked by:** 14 (Roll effect in rules and content), 16 (Editor ordered Action effect list).

**Status:** resolved

- [x] An Action list item can be a Roll draft: `sides`, `hitsOn`, `success` list, `failure` list and `failureEnabled`. Branch items are plain effects only.
- [x] "Lose HP" is an effect type (`amount` ≥ 1)
- [x] Controls:
  - a die-size select (d4, d6, d8, d10, d12, d20);
  - a Hit number integer input with an inline odds hint ("hits on 4+ · 50%");
  - a checkbox "Failure branch (weaker effect or backfire)".
- [x] A new Roll defaults to d6, 4+, success `[Deal 6]`, no failure branch
- [x] Shrinking the die below the Hit number keeps the value and shows an error (never clamps)
- [x] An unticked failure branch keeps its contents in the draft and omits them on save
- [x] Menu filtering:
  - Roll is offered in the Action list only while the card has none;
  - Lose HP is offered in the Action list and in Roll branches;
  - branch menus never offer Roll;
  - Synergy fallback and combo menus offer neither.
- [x] Field errors at list-index paths (e.g. `action.effects[1].hitsOn`, `action.effects[1].success[0].params.damage`):
  - "A Roll needs at least one success effect"
  - "Hit number must be between 2 and {sides}"
  - "Die size must be d4, d6, d8, d10, d12 or d20"
  - "A card may have only one Roll"
  - "Rolls can't be nested"
  - "Roll / Lose HP can't be a Synergy effect — move it to an Action card"
  - "Add a failure effect or untick the failure branch"
- [x] Editor Vitest covers each field error at its path, menu filtering, no clamping, and the kept failure branch
- [x] Editor canonical round trip: a Gambit Guard shape `[block, roll{d4, 3+, [block, draw]}]` and a Reckless Blow shape `[roll{d6, 4+, [damage], failure [loseHp]}]` load deep-equal to what was saved
- [x] `verify` passes

## Comments

- **Draft** (`src/card-editor/src/lib/card-draft.ts`): `ActionItemDraft` gains `RollDraft` (`{ kind: 'roll', sides, hitsOn, success: EffectDraft[], failure: EffectDraft[], failureEnabled }`). `newRoll()` is d6, 4+, success Deal 6, no failure branch. An unticked failure branch keeps its items and is omitted on save; `sides`/`hitsOn` keep whatever is set (never clamped).
- **Lose HP** is editor effect type `lose_hp` (param `amount`, integer ≥ 1) ↔ canonical `{ kind: 'loseHp', amount }`, added to `ACTION_EFFECT_TYPES` in `types.ts`.
- **Editing helpers:** `addActionRoll`, `setActionItemType(draft, i, type | 'roll')`, `addBranchEffect` / `removeBranchEffect(roll, 'success' | 'failure', …)`, `defaultParams(type)`, `rollOddsHint(sides, hitsOn)` ("hits on 4+ · 50%", empty while invalid).
- **Menus:** `actionItemTypeOptions(draft, i)` (plain types plus `'roll'` unless another item is a Roll), `canAddRoll(draft)` (gates the "+ Add Roll" button), `BRANCH_EFFECT_TYPES` (all plain types), `SYNERGY_EFFECT_TYPES` (all but `lose_hp`). CardForm's `EffectFields` snippet now takes the menu's option list (and an optional type-change handler); a loaded value the menu doesn't offer is still shown so its error makes sense.
- **Errors:** `action.effects[i].sides`, `.hitsOn`, `.success`, `.failure`, `.success[j].params.<field>`; "only one Roll" on the second Roll item `action.effects[i]`; a loaded nested Roll keeps its outer Roll as an `unsupported` item (saved unchanged) with "Rolls can't be nested" on `action.effects[i].success[j]`. Lose HP as a Synergy fallback/combo errors on `synergy.effect_type` / `synergy.combo.effect_type`; a loaded Roll there is held (`heldFallback`/`heldCombo`) with the Synergy message on `synergy.fallback` / `synergy.combo`.
- **Rules reuse:** the editor imports `DIE_SIDES`, `isDieSides`, `isValidHitsOn`, `hitChance` from `src/rules/roll.ts` (card-draft.ts, canonical-card.ts, CardForm.svelte); nothing mirrored.
- **Save endpoint:** `validateCanonicalCard` (`canonical-card.ts`) now accepts `roll` and `loseHp` and mirrors the catalog's placement rules (Roll only in an action list, not nested, one per card, die/Hit number/branch checks; loseHp ≥ 1 and not in a synergy). `CanonicalEffect` gains `CanonicalRoll` and `loseHp`.
- Out of scope, per decision 06: Live Preview card text for Rolls.
