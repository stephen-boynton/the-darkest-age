Status: needs-triage
Blocked by: 01

# Rules: stage, pair, expire by combo key

Slots keyed by combo key. Stage or play for combo-capable cards at `actionCost`. Pair with an ally's slot first, then your own slot staged earlier in the same turn; both cards resolve as combo versions. Unpaired expiry plays the card's normal action at the staged target. Exhaust at stage and play. Conditions gate staging and pairing only. Fizzle and scope rules (`comboScope`) keep working. Tests cover self-combo, partner combo, ally-first priority, stale own slot, replacement and expiry.

Spec: `../spec.md`. ADR: `docs/adr/0014-unified-cards-with-combo-versions.md`.

## Comments

Done. Slots are a list keyed by combo key; the `stage` row pairs with an ally's slot first, then the actor's own slot staged earlier this turn, else stages. Both cards resolve as combo versions, an unpaired expiry plays the card's action at the staged target, and conditions gate staging and pairing only. Tests: `test/combo.test.ts` (partner, self, ally-first, stale own slot, replacement, scope), `test/combo-slots.test.ts`, `test/combo-expiry.test.ts`, `test/combo-fizzle.test.ts`.
