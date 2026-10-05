# Card hover tooltip

## Context
Hand cards show only a terse, truncated summary (`describeEffects`, 11px, 40px tall, ellipsis) — e.g. "Strength 2", "Requires: … · Fallback: … · Synergy: …". Players can't tell what a card actually does. Goal: hovering a card (in hand, or a card in the center-play area showing what each combatant last played) pops up full explanatory rules text.

Decisions (user): text is **generated** from card data (like `describeTrait` in [classes.ts:134](src/content/classes.ts#L134)), no authored field. Scope: **hand cards + center-play cards**.

## Approach

### 1. View model — generate the text ([battle-view-model.ts](src/client/battle-view-model.ts))
Add exported `describeCardDetails(card: CardDefinition): string` — multi-line, full sentences, built next to existing `describeEffectLines` / `describeEffect` / `describeCondition` (reuse `faceRange`, `rollOf`, sentence-casing helper). Sections, each only when relevant:
- **Action (N energy):** effects in full sentences — "Deal 6 damage to an enemy.", "Gain 5 block.", "Give an ally 4 block.", "Deal 10 damage to all enemies.", "Lose 3 HP.", "Draw 2 cards.", "Apply 3 poison for 2 turns." etc. Verify each effect's target (self vs chosen target) in [resolve.ts](src/rules/resolve.ts) before wording.
- **Chance:** "Roll a d6 (50%): on 4–6, …; on 1–3, …".
- **Synergy (N energy):** "Stage it in the synergy strip. Requires: …. If an ally plays a card onto it: <combo effect>. If it expires unpaired (after N turns): <fallback>." Confirm `expiresAfterTurn` semantics in rules before wording.
- **Exhaust:** "Exhaust — removed for the rest of the battle once played."
- **Keyword glossary:** one line per status the card uses (Poison, Strength, Frail, Disarm), derived from behaviour in [statuses.ts](src/rules/statuses.ts) (poison = HP loss at turn start ignoring block; strength = +N damage dealt; frail = N less block gained; disarm = check play gate for exact rule).

Add `details: string` to `HandCardState` (set in `computeHandCards`, ~line 452) and to the played variant of `CenterPlaySlot` (~line 742); empty for unknown cards.

### 2. Stage — render the tooltip ([battle-stage.ts](src/client/battle-stage.ts))
Mirror the existing tracker tooltip pattern (`trackerTooltipNode`, mouseenter/mouseleave at ~line 211–227), stage-local (no battle-screen state):
- New `cardTooltip` `Konva.Label` (Tag + wrapped Text, fixed width ~260, `PANEL_FILL`/`GOLD` stroke like tracker tooltip, `listening: false`) on a new non-listening `tooltipLayer` added between `chrome` and `dragLayer` so it draws over everything except a dragged card/banner.
- Helper `showCardTooltip(text, anchorRect)`: positions above the card (hand: pointer down at card top centre; clamp x within `LOGICAL_WIDTH`; flip below if it would go off the top), `hideCardTooltip()`.
- `handCardNode`: on existing `mouseenter`/`mouseleave` also show/hide the tooltip with `card.details` (pass callbacks via `HandDraw`). Hide on `dragstart` and at start of `renderHand`/`renderCenterPlay` (redraw re-fires enter on new nodes).
- `centerPlay` layer: change to listening; make each played slot group listen for mouseenter/mouseleave → tooltip with `slot.details`. Keep its children non-interactive otherwise (no click handlers), so drop-target logic (`dropTargetAt`, rect-based) is unaffected.
- Skip showing when `details` is empty.

## Files
- [src/client/battle-view-model.ts](src/client/battle-view-model.ts) — `describeCardDetails`, `details` fields
- [src/client/battle-stage.ts](src/client/battle-stage.ts) — tooltip layer/node, hover wiring
- [test/battle-view-model.test.ts](test/battle-view-model.test.ts) — tests

## Verification
- TDD: in `test/battle-view-model.test.ts`, tests for `describeCardDetails` covering a plain action card, a Chance card (with/without failure), a synergy card with condition + fallback, an exhaust card, a status card (glossary line), and that `computeHandCards` / `computeCenterPlaySlots` populate `details`.
- `pnpm verify` (tsc, lint, tests, client build, CMS checks).
- Manual: `pnpm dev`, start a battle, hover each hand card and a played center card; check tooltip readable, stays on-screen at hand edges, hides on leave/drag/redraw, doesn't block drag-drop onto panels.
