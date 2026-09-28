# 16: Editor ordered Action effect list (prefactor)

**What to build:** In the card editor, an Action card holds an **ordered list of effects** that the designer can add to, remove from and reorder, instead of one effect. "Draw" (`amount`) joins the effect types. Loading a card never silently drops an effect. Today only the first action effect and the first Synergy fallback effect are read. Anything the draft can't hold (e.g. a Synergy fallback with more than one effect) loads as an actionable field error. The Synergy fallback and combo stay single-effect. There is no Roll yet (ticket 17).

Spec: [Chance cards](../spec.md), Card editor → Draft shape, New effect types, No silent drops. Decision: [Card-editor authoring for Roll](06-editor-roll-authoring.md).

**Blocked by:** None (can start immediately).

**Status:** resolved

- [x] Action mode's draft is an ordered effect list, and the UI can add, remove and reorder items
- [x] "Draw" is an effect type with an `amount`
- [x] Save writes the list in order to canonical `action`, and load reads every canonical `action` effect into the list
- [x] A canonical card the draft can't represent (e.g. a Synergy fallback with more than one effect) loads with an actionable field error rather than losing content
- [x] An Action card with no effects errors with "An Action card needs at least one effect"
- [x] Field errors for list items use list-index paths (e.g. `action.effects[1].params.damage`)
- [x] Editor Vitest covers add/remove/reorder, load of a multi-effect action, and no silent drops
- [x] The existing editor canonical round-trip test gains a multi-effect Action card that loads deep-equal to what was saved
- [x] `verify` passes

## Comments

**Implementation notes (for ticket 17).**
- Draft shape (`src/card-editor/src/lib/card-draft.ts`): `CardDraft.action` is an `ActionModeDraft` with `effects: ActionItemDraft[]`. `ActionItemDraft` is a union discriminated by `kind`: `{ kind: 'effect', effectType, params }` (an `EffectDraft`) or `{ kind: 'unsupported', effect: CanonicalEffect }`. Add the Roll draft as a third member `{ kind: 'roll', sides, hitsOn, success: EffectDraft[], failure: EffectDraft[], failureEnabled }`, and handle it in `actionToCanonical`, `canonicalActionItem`, `validateActionMode` and CardForm's `ActionSection`. `EffectFields(effect, prefix, idPrefix, typeLabel)` in CardForm renders any plain effect (reuse it for branch items with prefixes like `action.effects[1].success[0]`).
- `CardDraft.synergy` is a `SynergyModeDraft` (the old single-effect `ModeDraft`, renamed); `ModeDraft` no longer exists.
- List editing: `addActionEffect`, `removeActionEffect`, `moveActionEffect`, `newActionEffect` (Deal 1).
- Effect item errors use `action.effects[i].effect_type` / `action.effects[i].params.<field>`; item-level errors use `action.effects[i]`; the empty-list error is on `action.effects`.
- No silent drops: an action effect of a kind the editor can't show loads as an `unsupported` item (saved unchanged, in place; error "... Remove it from the list to save ..." until removed). Today, until ticket 17 lands, a loaded `roll` / `loseHp` effect shows this way. A Synergy fallback with more than one effect (or an unshowable kind) loads into `synergy.heldFallback`, and an unshowable combo into `synergy.heldCombo`. Both are saved unchanged, raise a field error on `synergy.fallback` / `synergy.combo`, and have a Discard button in the form.
- "Draw" is editor effect type `draw` with param `amount` (integer > 0), mapped to canonical `{ kind: 'draw', amount }`. It's added to `ACTION_EFFECT_TYPES` in `types.ts`, so it's offered in every effect menu (the catalog accepts draw anywhere). Ticket 17's menu filtering for Roll and Lose HP will need a per-menu option list; today all menus share `ALL_EFFECT_TYPES`.
- `validateCanonicalCard` (the save-endpoint check) no longer rejects an action list with more than one effect. It still rejects a fallback with more than one.
- Action-mode cost and effect checks no longer go through `validateCardMode`. Messages are now the plain `validateEffectParams` / "cost must be ..." text, without the old `.effect_params:` prefix.
