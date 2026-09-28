# 20: Chance card face and roll readout

**What to build:** In the battle screen, a player can read a Chance card's gamble before playing it and see every roll as it happens.
- **Card face:** a die badge over the art's top-right corner. The glyph matches the die size and shows the Hit number ("4+"), with the die size ("d6") and odds ("50%") underneath.
- **Summary lines:** the unconditional effects first ("Draw 1"), then the success face range ("4–6: Deal 12", or "6: Deal 20" when `hitsOn` = `sides`), then the failure range if a failure branch exists ("1–3: Lose 3 HP").
- **Roll readout:** on `DieRolled`, the roller's center play slot shows the result die (same glyph, green hit / red miss, the face value, "4+ hit" or "4+ miss"). It stays until that combatant's next `CardPlayed`.
- **Timing:** the roll holds 900 ms before the branch effects play.
- **Battle log:** "<name>: d6 → 5 (4+) HIT" / "… MISS".

Spec: [Chance cards](../spec.md), Battle client. Decision: [Chance card face and roll readout](05-card-face-and-roll-readout.md) (prototype variant B). Reuse the prototype's findings, not its code.

**Blocked by:** 14 (Roll effect in rules and content), 19 (Animator per-event durations).

**Status:** ready-for-agent

- [ ] Hand and center-play card faces in the view model carry badge data (`sides`, `hitsOn`, odds rounded from `(sides − hitsOn + 1) / sides`) and the face-range lines
- [ ] `describeEffects` gains Roll wording for the face-range lines
- [ ] Glyphs: d4 triangle, d6 square, d8 diamond, d10/d12/d20 hexagonal
- [ ] `CenterPlaySlot` 'played' gains an optional roll (`sides`, `hitsOn`, `value`, `success`), folded from played `DieRolled` events and cleared by that combatant's next `CardPlayed`. It's client-side history like `LastPlayedCards`.
- [ ] No panel float for the roll itself. Branch effects float as usual.
- [ ] `DieRolled` holds 900 ms in the animator; other events stay at 600 ms
- [ ] The battle log reads "<name>: d6 → 5 (4+) HIT" / "… MISS"
- [ ] The view model stays pure, and the Konva layer draws the badge and the result die (ADR 0005)
- [ ] `battle-view-model` tests driven by a fixture `DieRolled` cover badge data, face-range lines (including `hitsOn` = `sides` and a card with no failure branch), result-die folding and clearing, and log lines
- [ ] An `event-batch-animator` test covers the 900 ms `DieRolled` hold
- [ ] `verify` passes
