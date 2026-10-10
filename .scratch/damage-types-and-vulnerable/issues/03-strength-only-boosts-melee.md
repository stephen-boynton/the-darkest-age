Status: ready-for-agent
Blocked by: 01, 02

# 03: Strength boosts only melee hits

**What to build:** **Strength** adds damage only to hits from cards tagged `melee`. Fire and ranged hits ignore it. This applies to every way a card resolves: action, Roll branch, Combo version and unpaired action. The **Turn planner**'s expected incoming damage counts enemy Strength only for `melee` cards.

No shipped deck should change balance. Strength comes only from Warden cards, and their damage cards are all `melee` after ticket 02. Sharpshot loses its Strength scaling but isn't in any deck.

Spec: `../spec.md`.

- [ ] A `resolve` test: Strength adds to a melee card's hit.
- [ ] A `resolve` test: Strength doesn't add to a fire-only or ranged-only card's hit.
- [ ] A card tagged both `fire` and `melee` still gets Strength.
- [ ] The planner's expected incoming damage ignores enemy Strength for non-melee cards.
- [ ] The existing Strength, Warden and planner tests still pass, updated only where they relied on Strength boosting untagged cards.
