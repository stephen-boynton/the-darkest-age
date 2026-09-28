# 20: Chance card face and roll readout

**What to build:** In the battle screen, a player can read a Chance card's gamble before playing it and see every roll as it happens.
- **Card face:** a die badge over the art's top-right corner. The glyph matches the die size and shows the Hit number ("4+"), with the die size ("d6") and odds ("50%") underneath.
- **Summary lines:** the unconditional effects first ("Draw 1"), then the success face range ("4–6: Deal 12", or "6: Deal 20" when `hitsOn` = `sides`), then the failure range if a failure branch exists ("1–3: Lose 3 HP").
- **Roll readout:** on `DieRolled`, the roller's center play slot shows the result die (same glyph, green hit / red miss, the face value, "4+ hit" or "4+ miss"). It stays until that combatant's next `CardPlayed`.
- **Timing:** the roll holds 900 ms before the branch effects play.
- **Battle log:** "<name>: d6 → 5 (4+) HIT" / "… MISS".

Spec: [Chance cards](../spec.md), Battle client. Decision: [Chance card face and roll readout](05-card-face-and-roll-readout.md) (prototype variant B). Reuse the prototype's findings, not its code.

**Blocked by:** 14 (Roll effect in rules and content), 19 (Animator per-event durations).

**Status:** resolved

- [x] Hand and center-play card faces in the view model carry badge data (`sides`, `hitsOn`, odds rounded from `(sides − hitsOn + 1) / sides`) and the face-range lines
- [x] `describeEffects` gains Roll wording for the face-range lines
- [x] Glyphs: d4 triangle, d6 square, d8 diamond, d10/d12/d20 hexagonal
- [x] `CenterPlaySlot` 'played' gains an optional roll (`sides`, `hitsOn`, `value`, `success`), folded from played `DieRolled` events and cleared by that combatant's next `CardPlayed`. It's client-side history like `LastPlayedCards`.
- [x] No panel float for the roll itself. Branch effects float as usual.
- [x] `DieRolled` holds 900 ms in the animator; other events stay at 600 ms
- [x] The battle log reads "<name>: d6 → 5 (4+) HIT" / "… MISS"
- [x] The view model stays pure, and the Konva layer draws the badge and the result die (ADR 0005)
- [x] `battle-view-model` tests driven by a fixture `DieRolled` cover badge data, face-range lines (including `hitsOn` = `sides` and a card with no failure branch), result-die folding and clearing, and log lines
- [x] An `event-batch-animator` test covers the 900 ms `DieRolled` hold
- [x] `verify` passes

## Comments

- **Card face** (`src/client/battle-view-model.ts`): `describeEffectLines(card): string[]` is the face-range summary (unconditional effects, then `"4–6: Deal 12"` / `"6: Deal 20"`, then the failure range if any; a Synergy card's condition · fallback · combo stay on one line). `describeEffects` joins those lines with `\n`, so an action+synergy card now reads on two lines instead of one ` · `-joined line. Konva text draws the newlines.
- **Casing:** each effect list now reads in sentence case (`describeEffectList`): "Deal 8 to all enemies", "Lose 2 HP, draw 3", "Draw 3, lose 2 HP"; synergy labels are capitalised ("Requires: … · Fallback: Deal 10 · Synergy: Deal 8"). Conditions after "Requires:" stay lower case.
- **Badge:** `DieBadge { sides, hitsOn, odds, glyph }` (`odds` a whole percent from `hitChance` in `src/rules/roll.ts`), `DieGlyph = 'triangle' | 'square' | 'diamond' | 'hexagon'`. Exported helpers `dieBadge(roll)` and `dieGlyph(sides)`. `HandCardState.badge` and the 'played' `CenterPlaySlot`'s `badge` are null for a card with no Roll. The 'played' slot also gains `summary`.
- **Roll readout:** a separate client-side history `LastRolls` (`Record<combatantIndex, DieRoll>`, `NO_LAST_ROLLS`) folded by `recordLastRoll(state, played)`: `DieRolled` records, that combatant's next `CardPlayed` clears. `computeCenterPlaySlots(view, lastPlayedCards, cards, lastRolls)` and `BattleViewModelInput.lastRolls` are now required. The slot's `roll` is `ResultDie | null` (the `DieRoll` plus `glyph` and `caption` "4+ hit"/"4+ miss"), null rather than an absent field.
- **Timing:** `battleEventMs(event)` in `src/client/event-batch-animator.ts` (with `EVENT_MS` 600 and `DIE_ROLLED_MS` 900) is what `main.ts` passes as `eventMs`; main.ts no longer has its own `EVENT_MS`.
- **Log:** `describeEvent` reads `DieRolled` as "<name>: d6 → 5 (4+) HIT" / "… MISS" (falls back to "Combatant i"). `DieRolled` carries no `amount`, so it never floats.
- **Konva** (`battle-stage.ts`, untested by design): `dieBadgeNode` over the art's top-right corner (hand and center play), `resultDieNode` over the middle of the center-play art; the center-play art shrinks to make room for the summary lines.
