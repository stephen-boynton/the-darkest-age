# 17: Editor Roll and Lose HP authoring

**What to build:** A designer can author a Chance card in the card editor without hand-editing JSON:
- They add a Roll item to an Action card's effect list and pick its die size, Hit number, success list and an optional failure list.
- The editor shows the odds next to the Hit number.
- "Lose HP" is a new effect type.
- Invalid Rolls show the same rules `validateContent` enforces, as field errors at the right place.
- Unticking the failure branch or shrinking the die never throws away what the designer typed.

Spec: [Chance cards](../spec.md), Card editor. Decision: [Card-editor authoring for Roll](06-editor-roll-authoring.md).

**Blocked by:** 14 (Roll effect in rules and content), 16 (Editor ordered Action effect list).

**Status:** ready-for-agent

- [ ] An Action list item can be a Roll draft: `sides`, `hitsOn`, `success` list, `failure` list and `failureEnabled`. Branch items are plain effects only.
- [ ] "Lose HP" is an effect type (`amount` ≥ 1)
- [ ] Controls:
  - a die-size select (d4, d6, d8, d10, d12, d20);
  - a Hit number integer input with an inline odds hint ("hits on 4+ · 50%");
  - a checkbox "Failure branch (weaker effect or backfire)".
- [ ] A new Roll defaults to d6, 4+, success `[Deal 6]`, no failure branch
- [ ] Shrinking the die below the Hit number keeps the value and shows an error (never clamps)
- [ ] An unticked failure branch keeps its contents in the draft and omits them on save
- [ ] Menu filtering:
  - Roll is offered in the Action list only while the card has none;
  - Lose HP is offered in the Action list and in Roll branches;
  - branch menus never offer Roll;
  - Synergy fallback and combo menus offer neither.
- [ ] Field errors at list-index paths (e.g. `action.effects[1].hitsOn`, `action.effects[1].success[0].params.damage`):
  - "A Roll needs at least one success effect"
  - "Hit number must be between 2 and {sides}"
  - "Die size must be d4, d6, d8, d10, d12 or d20"
  - "A card may have only one Roll"
  - "Rolls can't be nested"
  - "Roll / Lose HP can't be a Synergy effect — move it to an Action card"
  - "Add a failure effect or untick the failure branch"
- [ ] Editor Vitest covers each field error at its path, menu filtering, no clamping, and the kept failure branch
- [ ] Editor canonical round trip: a Gambit Guard shape `[block, roll{d4, 3+, [block, draw]}]` and a Reckless Blow shape `[roll{d6, 4+, [damage], failure [loseHp]}]` load deep-equal to what was saved
- [ ] `verify` passes
