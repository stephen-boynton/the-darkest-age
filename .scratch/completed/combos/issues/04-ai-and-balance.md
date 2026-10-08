Status: needs-triage
Blocked by: 02

# AI profiles, turn planner and Balance Lab

Update the `rules` profile pass order and the Turn planner to enumerate play/stage and self-combos. Update plan scoring if it reads slots, Balance Lab reports and presets. Re-run balance and record results.

Spec: `../spec.md`. ADR: `docs/adr/0014-unified-cards-with-combo-versions.md`.

## Comments

Done. The `rules` pass order stages (pairing with an ally's or its own slot) before playing; the planner enumerates play/stage and plans self-combos; plan scoring reads the slot list; the Balance Lab reports `combo` totals including self-combos. Results are in `balance-results.md`.
