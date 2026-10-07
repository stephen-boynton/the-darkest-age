# Combos: self-combo and partner combo

Decisions: `docs/adr/0014-unified-cards-with-combo-versions.md`. Glossary: Combo version, Combo key, Self-combo, Partner combo, Staged card unpaired (`CONTEXT.md`).

## Summary

Replace the synergy card kind with one card kind. A card may carry a combo version. Cards sharing a combo key pair through a staged slot, whether the second card is the player's own (same turn) or an ally's.

## Out of scope

Taunt, Counter Strike, their "All" versions and the two new statuses (separate grilling). Combo versions on any card other than Sharpshot, Fireball and Opportunity Attack.

## Notes for implementers

When the code changes, retire or rewrite the old CONTEXT.md entries: **Card (canonical)** (the "action or synergy, never both" rule), **Synergy slot / colour**, **Fallback**, **Combo effect**, **Combo pairing**, **Slot expiry** and **Slot fizzle** where they mention colour, `synergyCost` or fallback.
