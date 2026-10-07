# ADR 0015: Statuses carry a source; Taunt restricts target choice

Status: Accepted. See `.scratch/taunt/`.

## Context

Combatants could attack any living enemy. Taunt needs a status that remembers who applied it, which no status did before.

## Decision

1. **Statuses gain an optional source**, the combatant who applied them. Taunt is the first user. It stays plain cloneable data and is part of planner and belief-state keys, which are derived from statuses.
2. **Taunt restricts target choice, not play.** Where an enemy-aimed row is offered, the single valid-actions computation returns just the taunter as the valid target set while the taunter is alive and on the opposing team. The human UI, session validation and both AI profiles consume that set, so no surface has its own logic. Session validation now checks explicit enemy targets against it; resolution also coerces to the taunter, so staged cards cannot hit an illegal target.
3. **The one play gate exception is attack-all.** Cards containing `damageAll` cannot be redirected to a single target, so the shared play gate rejects them as `taunted` while the actor is taunted by a living taunter.
4. **Two effect kinds, Disarm-style.** `taunt` and `tauntAll`, each with `duration` and no amount, counting down at the owner's turn end. A dead taunter ends the effect.

## Considered Options

- **Taunt as a general play gate** (taunted combatants may only play certain cards): blunts block, draw and shield cards that should stay usable. Rejected.
- **Redirect attack-all to the taunter:** changes what the card means. Rejected for gating.
- **Per-surface target checks** (UI, session, AI each filter): drifts out of sync. Rejected for the single valid-actions set.
- **Generic apply-status effect:** Disarm already uses separate kinds, and a generic one loses per-kind validation. Rejected.

## Consequences

Any future status needing to know who applied it can use the source. Ally-aimed effects, early taunt breaking and AI valuation of Taunt are out of scope.
