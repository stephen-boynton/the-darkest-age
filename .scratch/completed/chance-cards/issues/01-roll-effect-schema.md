# 01: Roll effect schema and resolution

Type: grilling
Status: resolved
Blocked by:

## Question

What exactly is the **Roll** effect in canonical content and in `resolve`?

- Shape inside `action: [...]`: the die size (which sizes are allowed: d4/d6/d8/d10/d12/d20?), the target number and its comparison ("hits on N+"), and the success and optional failure branches (lists of effects).
- Which effects a branch may hold (every existing kind? `draw`? the new self-harm effect?), and whether a card can mix a Roll with unconditional effects before or after it, and in what order they fire.
- Targeting: how `getValidActions` derives a Chance card's targets when its branches differ (e.g. success hits the chosen enemy and failure only harms self).
- Resolution: rolling from the battle `rngState` (and how that chains with the draw reshuffles), the order of events, and what happens when the target has died by the time a branch fires.
- The event: name and payload (die, target number, value rolled, outcome, card, source), and whether it's public.
- Validation rules in `validateContent`: at most one Roll per card? a target number within the die's range? an empty success branch rejected?

## Answer

Resolved by grilling on 2026-09-28.

**Vocabulary.** The number to meet or beat is the **Hit number** (field `hitsOn`), never "target number": *target* always means a combatant (`targetIndex`). CONTEXT.md is updated.

**Shape.** `{ kind: 'roll', sides, hitsOn, success: Effect[], failure?: Effect[] }`, which lives only in `action`. An absent `failure` means all-or-nothing. `sides` ∈ {4, 6, 8, 10, 12, 20}. Success means face ≥ `hitsOn`, with 2 ≤ `hitsOn` ≤ `sides`. There are no other comparisons.

**Mixing and order.** A card may mix a Roll with unconditional effects, which fire strictly in list order (e.g. `[draw 1, roll{…}]`). A card may have at most one Roll.

**Branch contents.** A branch may hold any existing effect kind, plus the self-harm effect (ticket 02). A `draw` in a branch draws normally: from the real deck in play, and from the belief-state deck during planning. `success` must be non-empty. `failure` must be absent or non-empty: an empty list is rejected, not normalised.

**Targeting.** `aimOf` looks through a Roll into both branches, alongside the card's unconditional effects. The existing precedence stands (enemy beats ally, then nothing). Self-harm never contributes aim. The one target chosen at play time is used by whichever branch fires.

**Rolling.** Each Roll takes exactly one `nextRandom(state.rngState)` step, whatever the outcome, and the face is `floor(value × sides) + 1`. It runs at its place in the effect list, so any reshuffle from an earlier draw in the same card has already advanced the chain.

**Forced outcomes (the planner seam).** This is a rules-internal option on `resolve` (an extra parameter or `RulesConfig` field) and never travels on the wire. A forced roll still advances `rngState` by one step. It emits the same event with a representative face: the Hit number on success, 1 on failure. Budget accounting is ticket 04's to settle.

**Dead target.** If the chosen target has died by the time a branch fires, that branch's single-target effects fizzle, as explicit dead targets do for action plays today. The roll still happens and is shown.

**Battle decided mid-card (all cards, not just Rolls).** Once only one team is left alive (or none), a card's remaining effects stop resolving. A win already earned can't be undone by the rest of the card, e.g. a backfire after the killing blow. No existing card can reach this, so nothing shipped changes.

**Event.** `DieRolled { combatantIndex, cardId, sides, hitsOn, value, success }`, emitted after `CardPlayed` and before the branch's effects. It is public, and `redactEventsForViewer` doesn't touch it.

**Validation (`validateContent`).**
- A `roll` appears only in `action`, never in a synergy `effect` or `fallback`.
- At most one per card, and none nested inside a branch.
- `sides` must be in the set.
- `hitsOn` must be an integer with 2 ≤ `hitsOn` ≤ `sides`.
- `success` must be non-empty, and `failure` must be absent or non-empty.
- Each branch effect is validated like any other effect.

Branches that happen to be identical are not checked.
