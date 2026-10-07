Status: ready-for-agent

## Problem Statement

Combatants can currently attack any living enemy they choose. There is no way for a player or enemy to force the opposing side to focus a particular combatant, so there is no "tanking" or "protect the squishy ally" play. Designers also cannot author such a card through the CMS.

## Solution

Add a **Taunt** status. A taunted combatant that plays an enemy-aimed effect on its turn may only target the combatant who taunted it. A variant effect, **Taunt all**, applies Taunt to every living combatant on the opposite side (all enemies when a player plays it, all players when an enemy plays it). Taunt behaves like Disarm for timing: it lasts a number of the owner's turns and counts down at the owner's turn end. Taunt ends (target choice reverts to all living enemies) if the taunter dies. While taunted, a combatant cannot play attack-all cards.

## User Stories

1. As a player, I want to play Taunt on an enemy, so that its attacks must target my tough character instead of my fragile one.
2. As a player, I want to play Taunt all, so that every enemy is forced to target me for a few turns.
3. As a player, I want to see which enemies are taunted and by whom, so that I can predict who they will attack.
4. As a player, I want a taunted enemy's attacks, poison and disarm effects to all be forced onto the taunter, so that Taunt cannot be sidestepped with a different effect type.
5. As a player, I want Taunt to expire after its stated duration, so that its cost and benefit are predictable.
6. As a player, I want Taunt to end when I die, so that enemies are not locked onto a dead target.
7. As a player who is taunted by an enemy, I want the target UI to only offer the taunter, so that I cannot submit an illegal target.
8. As a taunted player, I want attack-all cards shown as unplayable with a clear reason, so that I understand why I cannot play them.
9. As a taunted player, I want non-attack cards (block, draw, shield team) to remain playable, so that Taunt restricts targeting rather than shutting me down.
10. As a player, I want a re-taunt on an already-taunted enemy to refresh duration and point it at the newer taunter, so that stacking behaves sensibly.
11. As an enemy designer, I want enemies to be able to play Taunt and Taunt all against players, so that fights have more variety.
12. As an enemy AI (rules and planner profiles), I want to choose only among legal targets while taunted, so that I never submit an invalid intent.
13. As the turn planner, I want taunted targeting reflected in the valid action set, so that search and scoring remain correct without special cases.
14. As a card designer, I want Taunt and Taunt all as effect types in the CMS, with a duration field, so that I can author them without editing JSON.
15. As a card designer, I want validation to reject Taunt effects with an amount or a duration below 1, so that bad data is caught early.
16. As a card designer, I want the CMS card hover stats and rules text to describe Taunt effects, so that I can check them at a glance.
17. As a player, I want the card hover tooltip to explain Taunt in its glossary lines, so that I do not need to read docs.
18. As a combo designer, I want Taunt and Taunt all usable in combo effect lists, so that combos can carry them.
19. As a player, I want a staged card whose stored target is no longer legal (taunt applied after staging) to resolve against the taunter, so that nothing resolves against an illegal target.
20. As a multiplayer host, I want the session to reject an explicit enemy target that violates Taunt, so that hand-built intents cannot bypass it.
21. As a balance tester, I want a sim preset using Taunt, so that I can measure its impact.
22. As a maintainer, I want Taunt documented in the domain glossary and an ADR, so that future work respects why it restricts targets rather than plays.

## Implementation Decisions

- Statuses gain an optional **source** (the combatant who applied them). Taunt is the first status to use it. It must remain plain cloneable data and be included in planner/belief-state keys (already derived from statuses).
- Two new effect kinds: `taunt` (single enemy target, `duration`) and `tauntAll` (all living opposite-side combatants, `duration`). Neither takes an `amount`. Disarm is the model: separate effect kinds, not generic apply-status.
- Taunt counts down at the owner's turn end, like Disarm; duration N covers the owner's next N turns. Re-applying takes the longer duration and overwrites the source with the newer taunter.
- **Where the restriction lives:** the single valid-actions computation. When a card row is enemy-aimed and the actor has Taunt whose source is alive and on the opposing team, the valid target set is just the taunter. The human UI, session validation, and both AI profiles all consume that set, so no per-surface logic is added.
- Session intent validation must be tightened so explicit enemy targets are checked against the valid set (today only ally targets are).
- Resolution also coerces enemy target selection to the taunter when taunted, so staged cards and unpaired-expiry fallbacks cannot hit an illegal target.
- The restriction applies to all enemy-aimed effects: damage, poison, disarm, and taunt itself.
- **Attack-all cards** (cards containing `damageAll`) are unplayable while the actor is taunted by a living taunter. This goes through the shared play gate so the UI, valid actions, session and AI agree, with a new reject reason.
- If the taunter is dead, Taunt has no effect on targeting or play gating (target set reverts to all living enemies; attack-all playable).
- Content catalog and the CMS canonical contract both accept the new kinds with Disarm-style validation (duration ≥ 1, no amount). The CMS editor, draft conversion, hover stats and rules text are extended. Both new kinds are allowed in action and combo effect lists.
- Plan scoring treats Taunt as low/no value initially; exhaustiveness must still be satisfied.
- Client: rules text for both kinds, glossary entries in the hover tooltip, and a "Taunted" status shown on the combatant.
- Docs: add a Taunt entry to the domain glossary beside Disarm, and a short ADR recording that statuses carry a source and that Taunt restricts target choice (plus attack-all gating) rather than being a general play gate.

## Testing Decisions

- **Seam:** one high seam — the rules engine through `computeValidActions`/play gate and the battle session's submit-intent path, asserting the same outcome on every surface (human validation, valid actions, AI choice). Content/CMS validation and view-model text are pure-function seams already existing.
- Good tests assert external behavior only: which targets are offered or accepted, what statuses exist after a card resolves, which intents are rejected, what text is rendered. They do not assert internal helper calls.
- Cases: Taunt applies with correct source and duration; counts down at turn end; re-taunt overwrites source and keeps longer duration; target set restricted to taunter for damage/poison/disarm; session rejects non-taunter enemy target; taunter death restores full targeting and attack-all; attack-all unplayable while taunted but other cards playable; Taunt all hits every living opposite-side combatant for both player and enemy actors; staged card coerced to taunter; both AI profiles only choose legal targets.
- Prior art: Disarm tests in the status-effects test file; the play-gate test's all-surfaces helper; targeting and valid-actions tests; combo-expiry tests for staged edge cases; enemy-policy and turn-planner tests; content validation tests for Disarm; view-model glossary tests; CMS draft round-trip, card-stats and card-form tests.

## Out of Scope

- Taunt interacting with ally-aimed effects or team shields.
- Taunt breaking early on damage, or a "break taunt" card.
- Smarter AI valuation of Taunt (planner scoring beyond a no-op/small value).
- New cards and balance tuning beyond a single sim preset.
- Redirecting attack-all effects to the taunter (they are gated instead).

## Further Notes

- Decisions confirmed with the user: attack-all cards are unplayable while taunted; Taunt ends when the taunter dies; Taunt restricts all enemy-aimed effects and has Disarm-style duration.
- Seams above were chosen as the existing ones; confirm they match expectations before implementation.
