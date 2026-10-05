# 01: Hand card tooltip — action cards

**What to build:** Hovering a card in the hand pops up a tooltip with the card's full rules text, generated from card data (no authored field). This slice builds the tooltip itself end to end and the first sections of the generated text:

- **Action (N energy):** each effect as a full sentence — e.g. "Deal 6 damage to an enemy.", "Gain 5 block.", "Give an ally 4 block.", "Deal 10 damage to all enemies.", "Lose 3 HP.", "Draw 2 cards.", "Apply 3 poison for 2 turns." Verify each effect's target (self vs chosen target) against the rules resolver before wording it.
- **Exhaust:** "Exhaust — removed for the rest of the battle once played."

The generator is a new exported view-model function (`describeCardDetails`) living beside the existing short-summary helpers and reusing them where sensible (face range, roll lookup, sentence casing). Hand card state gains a `details` string (empty for unknown cards).

The tooltip mirrors the existing turn-tracker tooltip pattern (panel fill, gold stroke, fixed width ~260, wrapped text, non-listening), on its own non-listening layer drawn above chrome but below the drag/banner layers. It is stage-local — no battle-screen state.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] `describeCardDetails` produces Action and Exhaust sections in full sentences; tests cover a plain action card and an exhaust card
- [ ] Effect wording matches the actual target each effect resolves against in the rules
- [ ] Hand card state includes `details`; test shows `computeHandCards` populates it (empty for unknown card)
- [ ] Hovering a hand card shows the tooltip above the card; leaving hides it
- [ ] Tooltip stays on-screen at hand edges (x clamped to stage width; flips below if it would go off the top)
- [ ] Tooltip hides on drag start and when the hand / center play redraws
- [ ] No tooltip shown when `details` is empty
- [ ] `pnpm verify` passes; manual check in `pnpm dev`
