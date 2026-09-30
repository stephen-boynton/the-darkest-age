# 05: Chance card face and roll readout

Type: prototype
Status: resolved
Blocked by: 01, 02

## Question

How does a Chance card read, and how does a roll show in battle?

Prototype the card face (die size, target number, success and failure text, e.g. "d6 · 4+ → 12 damage / else take 3") on the Konva battle screen (ADR 0005), plus a plain roll readout: where the die and result appear, for how long, and the battle log line. No dice animation.

## Comments

**From Roll effect schema and resolution (01).** The event is `DieRolled { combatantIndex, cardId, sides, hitsOn, value, success }`: public, unredacted, emitted after `CardPlayed` and before the branch effects. This ticket now also owns how the client view model and battle log consume it (graduated from "Wire and view" in the map's fog).

**From Self-harm effect for backfires (02).** The backfire effect is `loseHp`. Its card text should read "Lose N HP", not "take N", since it skips block and is never scaled. It arrives as `DamageDealt` with `sourceIndex = targetIndex` and a new `cause: 'hpLoss'` (poison ticks get `cause: 'poison'`), so the battle log can name it. The HP float already works unchanged.

## Answer

Resolved by prototype on 2026-09-28. Variant **B (die badge + die on the played card)** won over A (rules text + panel float) and C (Chance band + board banner).

Prototype (primary source): branch `prototype/chance-card-face`, `src/client/chance-cards.PROTOTYPE.ts`. Run `pnpm proto:chance-cards` on that branch and use `?variant=B`.

**Card face.**
- A die badge over the top-right corner of the art: a die-shaped glyph for the die size (d4 triangle, d6 square, d8 diamond, larger dice hexagonal) with the **Hit number** on it ("4+"), then the die size ("d6") and the success odds ("50%", computed as `(sides − hitsOn + 1) / sides`, rounded) underneath.
- The summary area lists the branches by **face range**, one line each: unconditional effects first (e.g. "Draw 1"), then the success range ("4–6: Deal 12", or just "6: Deal 20" when `hitsOn` = `sides`), then the failure range when a failure branch exists ("1–3: Lose 3 HP"). A card with no failure branch has no failure line.
- Self-harm reads "Lose N HP" (per the Self-harm effect ticket). `describeEffects` gains Roll and `loseHp` wording to match. The card is otherwise the normal hand card.
- The same badge and text apply wherever the card face is drawn (hand and center play).

**Roll readout.**
- On `DieRolled`, the roller's **center play slot** (which already shows the card just played) gets a result die: the same glyph in green for a hit or red for a miss, showing the face value, with "4+ hit" or "4+ miss" under it.
- The die stays until that combatant plays another card (its next `CardPlayed` clears it), like the last played card. It's client-side history derived from played events, like `LastPlayedCards`, not server state.
- No panel float for the roll itself. The branch effects float as usual (damage, block, and HP loss as "-N" on the roller's own panel).
- `DieRolled` holds for **900 ms** before the branch effects play, against the normal 600 ms per event. The event-batch animator therefore needs a per-event duration (at least for `DieRolled`) instead of one fixed `perEventMs`.

**Battle log.**
- `DieRolled`: "<name>: d6 → 5 (4+) HIT" or "… MISS".
- HP loss (`DamageDealt` with `cause: 'hpLoss'`): "<name> loses N HP".
- These need `describeEvent` to know combatant names, which today it doesn't. The view model supplies them.

**View model (for slicing).** `CenterPlaySlot` 'played' gains an optional roll (`sides`, `hitsOn`, `value`, `success`), folded from played `DieRolled` events and cleared by that combatant's next `CardPlayed`. The hand card and center-play card faces get the badge data (`sides`, `hitsOn`, `odds`) and the face-range lines. All of it is pure and tested like the rest of `battle-view-model.ts`, with the Konva layer drawing it.
