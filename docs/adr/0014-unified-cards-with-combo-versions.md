# ADR 0014: One card kind, with combo versions matched by combo key

Status: Accepted. Supersedes the separate-synergy-card model (see `CONTEXT.md`, Card and Combo pairing) and amends the card shape in [ADR 0001](0001-canonical-content-layout.md): `synergy`, `synergyCost` and `fallback` give way to `combo` on an ordinary card. See `.scratch/combos/`.

## Context

A card had either `action` or `synergy`, never both. A synergy card could only be staged, cost `synergyCost` on its own row, paired by `colour`, and fell back to separate `fallback` powers when unpaired. That made a combo something only an ally could trigger, and tied pairing to three colours. We want two kinds of combo, a **Self-combo** and a **Partner combo**, to use the same cards, and combos to amplify cards (for example Taunt + Counter Strike become Taunt All + Counter Strike All).

## Decision

1. **Every card is an ordinary playable card.** A card may also carry a **Combo version**: an authored amplified form of itself. There is no synergy-only card kind.
2. **Cards match by Combo key, not colour.** A key is an authored label from a closed list. Two cards match when they share one. Colour is cosmetic.
3. **Self-combo and Partner combo are one mechanism.** Staging a combo-capable card fills the slot for its key. A key-matching second card pairs with a live slot, and both cards resolve as their combo versions. The second card comes from an ally (partner) or from the staging combatant (self).
4. **Pairing rules.** A combatant pairs with their own slot only if it was staged earlier in the same turn; older slots wait for an ally. When several slots match, an ally's slot is paired first, then the player's own.
5. **One slot per combo key** per combatant. Staging the same key again replaces the slot.
6. **One cost.** Staging costs the card's `actionCost`. `synergyCost` and the synergy row are removed. The player chooses to play or stage a combo-capable card.
7. **Unpaired expiry plays the card's normal action** at the target chosen when staging. This replaces `fallback`. Exhaust applies at stage and at play. A staging condition gates staging and pairing only, never a normal play.
8. **Migration.** Sharpshot, Fireball and Opportunity Attack share the key `strike`. Their old combo effect becomes the combo version and their old fallback becomes the normal action. No other card gains a combo version here, and Taunt and Counter Strike are separate work.

## Considered Options

- **Keep two card kinds and let synergy cards self-combo:** the smallest change, but a self-combo and a partner combo would use different cards, which contradicts the design goal. Rejected.
- **Colour-matching:** a colour matches too many cards (Taunt would pair with Fireball). Rejected for a closed authored key list, which also fits ADR 0010's closed-list approach.
- **Explicit authored pairs:** precise, but every new card edits every partner. Rejected.
- **Generic "single target becomes all" transform:** cannot express what amplified means for a card like Taunt. Rejected for per-card combo versions.
- **Combo as playing two cards in sequence, amplifying only the second:** the first card has already resolved. Rejected: staging first keeps both amplified and reuses the existing slot machinery.
- **Keep a separate `synergyCost` or `fallback`:** more fields, with a second concept of what an unplayed card does. Rejected.

## Consequences

Content in `cards.json` migrates (`synergy` becomes `combo`, `fallback` is dropped, `synergyCost` is removed), and the validator, rules text generation, play gate, valid actions, AI profiles and planner, Balance Lab, card editor and battle UI all change. Replay of saved battles under the old model is not preserved. Combos can no longer be started by colour, so a future card needs a key to take part. The Warden has Distract as its only combo-capable card until more are authored.

## Implementation notes

Settled while building it, none of which changes the decision above:

- **Two rows.** A combo-capable card has the `action` row (a normal play, which never pairs) and the `stage` row (pairs with a pairable slot, else stages), both at `actionCost`. `CardRow` is `'action' | 'stage'`; valid targets are listed per row.
- **A paired slot is the only slot cleared.** Pairing with an ally never clears the stager's own slots, and a stale own slot (staged on an earlier turn) is replaced only by staging its key again.
- **Migrated cards keep `exhaust: true`.** Sharpshot and Opportunity Attack gain it (Fireball had it), since a synergy card always exhausted when staged. The flag now applies to a normal play too.
- **Staging got cheaper.** Fireball and Opportunity Attack used to cost 2 to stage and now cost their `actionCost`, 1. See `.scratch/combos/balance-results.md`.
- **Retired names.** `SynergyExpired`/`SynergyFizzled` are `ComboExpired`/`ComboFizzled`; `BattleState.synergySlots` is `comboSlots`; the balance report's `synergy` totals are `combo`. The `stagedSynergy` planner weight keeps its name, since it is a persisted setting.
