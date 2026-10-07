Status: needs-triage
Blocked by: none

# Card model: combo version, combo key, content migration

Replace `synergy`/`fallback`/`synergyCost` with an optional `combo { key, conditions?, effect, expiresAfterTurn }` on an ordinary card. Add the closed combo-key list and validate it. Migrate Sharpshot, Fireball and Opportunity Attack onto key `strike` (old fallback becomes `action`, old effect becomes the combo version). Update the catalog validator and rules text generation. Card editor edits the new shape.

Spec: `../spec.md`. ADR: `docs/adr/0014-unified-cards-with-combo-versions.md`.

## Comments

Done. `CardDefinition` carries `action` and an optional `combo { key, conditions?, effect, expiresAfterTurn }`; `COMBO_KEYS` (`['strike']`) is validated in `src/content/catalog.ts`, which also rejects a leftover `synergy` block. Sharpshot, Fireball and Opportunity Attack migrated (old fallback is the action, `exhaust: true` kept). Rules text is generated from the combo version, and the card editor edits the new shape (cost, effects, an optional Combo version section).
