# 06: Card-editor authoring for Roll

Type: grilling
Status: resolved
Blocked by: 01, 02

## Question

How does the card editor author a Roll and the self-harm effect?

- How a Roll is represented in the Editor draft (`CardDraft`): nested branch effect lists in the form, and their conversion to and from canonical cards.
- Controls for die size and target number, the failure-branch toggle, and the editor's per-card effect lists.
- Validation errors for invalid Rolls (per the Editor draft rule that features which can't be expressed are rejected with actionable errors, not dropped).
- Whether the editor preview shows the success odds (e.g. "50%").

## Comments

**From Self-harm effect for backfires (02).** The self-harm effect is `loseHp`, labelled "Lose HP" in the editor, with an `amount` integer ≥ 1 and no duration. It's allowed in `action` effects (top level or inside a Roll branch) and rejected in a synergy combo effect or fallback. The editor should offer it only there, or surface that rejection as an actionable error.

**From Chance card face and roll readout (05).** The battle card face shows a die badge (Hit number, die size, success odds as a rounded %) and lists the branches by face range ("4–6: Deal 12 / 1–3: Lose 3 HP"), via `describeEffects`. If the editor preview reuses that summary and badge data, it shows the odds for free. What's left for this ticket is whether the editor should show them, not how they read.

## Answer

Resolved by grilling on 2026-09-28.

**Starting point (facts from `src/card-editor/src/lib/card-draft.ts`).** `ModeDraft` holds one effect per mode. `canonicalCardToDraft` reads only `action[0]` and `synergy.fallback[0]`, so extra effects are silently dropped on load, which breaks the Editor draft rule. `draw` has no editor representation. The Live Preview shows art only.

**Draft shape.** The Action mode becomes an **ordered effect list** that can be added to, removed from and reordered. Each item is either a plain effect or a Roll. A Roll draft holds `sides`, `hitsOn`, a `success` list, a `failure` list, and a `failureEnabled` flag. Branch items are plain effects only. The Synergy fallback and combo stay single-effect, as they are today. An Action card with no effects is an error ("An Action card needs at least one effect").

**Expressible content.** `draw` becomes an editor effect type ("Draw", `amount`). `loseHp` is added as "Lose HP" (`amount` ≥ 1). Loading never silently drops an effect again. Anything the draft can't hold, such as a Synergy fallback with more than one effect, loads as an actionable field error.

**Roll controls.**
- **Die size:** a select with d4, d6, d8, d10, d12 and d20.
- **Hit number:** an integer input.
- **Failure branch:** a checkbox labelled "Failure branch (weaker effect or backfire)".
- **New Roll:** d6, 4+, success `[Deal 6]`, no failure branch.
- **Die shrinks below the Hit number:** the value is kept and an error shows ("Hit number must be between 2 and 4"). It is never clamped silently.
- **Failure branch unticked:** its contents stay in the draft and are omitted on save, so ticking it again loses nothing.

**Where effects are offered (menus are filtered, validation is the backstop).**
- **Roll:** in the Action list only, and only while the card has none.
- **Lose HP:** in the Action list and in Roll branches.
- **Branch menus:** never offer Roll.
- **Synergy fallback and combo menus:** offer neither.

Illegal content loaded from JSON still surfaces as field errors.

**Validation.** The draft mirrors every `validateContent` Roll rule (ticket 01) as a field error pinned to its control. Paths use list indices, e.g. `action.effects[1].hitsOn` and `action.effects[1].success[0].params.damage`. Messages:
- "A Roll needs at least one success effect"
- "Hit number must be between 2 and {sides}"
- "Die size must be d4, d6, d8, d10, d12 or d20"
- "A card may have only one Roll"
- "Rolls can't be nested"
- "Roll / Lose HP can't be a Synergy effect — move it to an Action card"
- "Add a failure effect or untick the failure branch": an empty failure branch that is ticked is an error, not normalised.

**Odds.** An inline hint next to the Hit number input ("hits on 4+ · 50%"). Card text in the Live Preview, and moving `describeEffects` out of `src/client/` to share it, are out of this effort's scope: that's an editor feature for every card, not a Roll feature.
