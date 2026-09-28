# 16: Editor ordered Action effect list (prefactor)

**What to build:** In the card editor, an Action card holds an **ordered list of effects** that the designer can add to, remove from and reorder, instead of one effect. "Draw" (`amount`) joins the effect types. Loading a card never silently drops an effect. Today only the first action effect and the first Synergy fallback effect are read. Anything the draft can't hold (e.g. a Synergy fallback with more than one effect) loads as an actionable field error. The Synergy fallback and combo stay single-effect. There is no Roll yet (ticket 17).

Spec: [Chance cards](../spec.md), Card editor → Draft shape, New effect types, No silent drops. Decision: [Card-editor authoring for Roll](06-editor-roll-authoring.md).

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] Action mode's draft is an ordered effect list, and the UI can add, remove and reorder items
- [ ] "Draw" is an effect type with an `amount`
- [ ] Save writes the list in order to canonical `action`, and load reads every canonical `action` effect into the list
- [ ] A canonical card the draft can't represent (e.g. a Synergy fallback with more than one effect) loads with an actionable field error rather than losing content
- [ ] An Action card with no effects errors with "An Action card needs at least one effect"
- [ ] Field errors for list items use list-index paths (e.g. `action.effects[1].params.damage`)
- [ ] Editor Vitest covers add/remove/reorder, load of a multi-effect action, and no silent drops
- [ ] The existing editor canonical round-trip test gains a multi-effect Action card that loads deep-equal to what was saved
- [ ] `verify` passes
