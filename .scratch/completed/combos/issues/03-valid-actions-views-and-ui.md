Status: needs-triage
Blocked by: 02

# Valid actions, views and battle UI for play-or-stage

Expose both play and stage for combo-capable cards in valid actions and views. Remove the synergy row and `synergyCost` display. Show staged slots by combo key. Card hover text generated from the combo version.

Spec: `../spec.md`. ADR: `docs/adr/0014-unified-cards-with-combo-versions.md`.

## Comments

Done. `ValidAction.targetIndices` is per row; both `action` and `stage` rows are offered for combo-capable cards. The synergy row and cost are gone: hand cards show "Stage combo (cost)", the strip shows staged slots by combo key, and the hover text is generated from the combo version.
