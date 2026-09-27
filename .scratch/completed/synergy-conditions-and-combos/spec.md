Status: ready-for-agent

# Synergy Staging Conditions, Fallback Powers, and Two-Card Combos

## Problem Statement

The game is co-op: players work together to take out strong enemies, and Synergy cards are how they do it. The designed mechanic is a real decision puzzle, but the game only implements half of it.

- **Staging checks energy only.** A Synergy card should need its energy cost *and* an optional staging condition.
  - Fireball (Mage, red) should need the Mage to be under 50% HP.
  - Sharpshot (Archer, red) should need that the Archer did not defend last turn.
- **The card editor blocks conditions.** It has a Conditions editor, but refuses to save any card that uses one: "Conditions are not supported by the canonical card contract". ADR 0001, decision 5, says this rejection lasts only until the rules engine supports conditions.
- **A Synergy card that goes unpaired does nothing.** When the slot expires, the card is simply lost. It should use its non-synergy powers (e.g. single-target damage) instead.
- **Only one card's effect fires in a combo.** Today only the held slot's synergy effect fires, against the first living enemy. The design has both cards contribute. For example, the arrow hits the fireball, and it explodes on every enemy.
- **There is no way to hit all enemies**, so the signature combo can't be expressed.

The result is that players never face the intended choices. Does the Mage take damage on purpose to reach the threshold, or wait for it to happen naturally? Does the Archer skip defending this turn to line up the shot next turn?

## Solution

A Synergy card is played only by staging it. Staging requires paying its synergy cost and meeting every one of its staging conditions. The player picks a target when staging.

- **Combo pairing.** An ally stages a colour-matched Synergy card while the slot is held; the ally must also meet their own card's conditions. The combo fires, and both cards' combo effects resolve, each sourced from its own owner.
- **Fallback.** If no partner arrives before the slot expires, the staged card fires its fallback (its non-synergy powers, if any) at the target chosen when staging. If that target is dead, it hits the first living enemy. Either way, the card stays exhausted.
- **Greyed-out cards.** A card whose condition isn't met is shown as unplayable, with the reason `condition_unmet`. The enemy AI respects the same gate.
- **Editor and catalog.** Designers can author conditions, fallback powers, and combo effects in the card editor and save them to the canonical card catalog.
- **Content.** Sharpshot and Fireball are added to the card catalog as the reference cards. They are not added to any deck.

## User Stories

1. As a co-op player, I want a Synergy card to require both its energy cost and its staging condition, so that staging it is a deliberate choice rather than an automatic play.
2. As the Mage player, I want Fireball to become stageable only when I am below 50% HP, so that the fight has to prove I need it.
3. As the Mage player, I want Fireball to become stageable the moment my HP drops below half, however that happens, so that I can choose to take damage on purpose or let it happen naturally.
4. As the Archer player, I want Sharpshot to be stageable only if I did not defend on my previous turn, so that I have to commit to setting up my shot.
5. As the Archer player, I want defending this turn to lock Sharpshot out for my next turn, so that choosing to defend has a clear trade-off.
6. As a player, I want a card whose condition isn't met to appear greyed out, with a reason I can recognise, so that I know why I can't play it.
7. As a player, I want the server to reject a condition-unmet play without spending energy or moving the card, so that a stale client can't cheat or waste my turn.
8. As a player, I want my ally's pairing card to need its own condition met too, so that both halves of a combo are earned.
9. As a player, I want to choose a target when I stage a Synergy card, so that I control where its fallback power lands if no one pairs with it.
10. As a player, I want my staged card's fallback power to fire at my chosen target when the slot expires unpaired, so that a missed combo still does something useful.
11. As a player, I want the fallback to hit the first living enemy if my chosen target died in the meantime, so that the power isn't wasted.
12. As a player, I want a Synergy card with no fallback power to simply expire, so that designers can make all-or-nothing combo cards.
13. As a player, I want a staged card that I replace with a new stage, or that fizzles, to be discarded without firing its fallback, so that only running out of time triggers the fallback.
14. As a co-op player, I want both cards' combo effects to fire when my ally pairs with my slot, so that each of us contributes to the combo.
15. As a co-op player, I want each combo effect to use its own owner's stats (e.g. strength), so that buffing either player improves the combo.
16. As a co-op player, I want Sharpshot + Fireball to damage every living enemy, so that the combo can take on groups and strong enemies.
17. As a co-op player, I want a single-target combo effect to hit the target its owner chose, so that combos can focus a strong enemy.
18. As a player, I want a ComboFired event that names both combining players and cards, so that the battle screen can animate the combo properly.
19. As a player, I want the combo and fallback damage to show up as normal damage events per enemy hit, so that HP bars and damage floats animate correctly.
20. As a player, I want the battle to end immediately if fallback or combo damage kills the last enemy, so that victory is never delayed.
21. As a player, I want the card's text to show its condition, its fallback, and its combo effect, so that I can plan without memorising cards.
22. As a player facing or teaming with the AI, I want the AI to skip Synergy cards whose conditions it doesn't meet, so that the AI plays by the same rules.
23. As a card designer, I want to add "self HP below X%" and "did not defend last turn" conditions to a Synergy card in the card editor, so that I can author gated combo cards without editing JSON.
24. As a card designer, I want to author a Synergy card's fallback effect and combo effect separately in the editor, so that the unpaired and paired outcomes can differ.
25. As a card designer, I want an "attack all" combo effect that saves as a damage-all-enemies effect, so that I can author area combos.
26. As a card designer, I want the editor to still reject condition types the engine doesn't support yet, with a message on that field, so that nothing is silently dropped (per ADR 0001).
27. As a card designer, I want the editor to reject a card with both Action and Synergy enabled, so that Synergy cards are only ever played by staging.
28. As a card designer, I want a saved card to reload in the editor exactly as I authored it, so that editing never corrupts conditions, fallback, or combo.
29. As a card designer, I want the game to refuse to start when cards.json contains a malformed condition, fallback, or damage-all effect, with an error naming the card, so that content bugs surface early.
30. As a card designer, I want the HP threshold expressed as a fraction of max HP, so that one card works for characters with different HP totals.
31. As a card designer, I want Sharpshot and Fireball in the card catalog, so that I can build Archer and Mage decks around them.
32. As a developer, I want one play-gate function to decide whether a card can be played in a row, so that the rules engine, valid actions, and session validation can never disagree.
33. As a developer, I want the whole mechanic to stay deterministic and replayable, so that the same seed and intents give the same event log.

## Implementation Decisions

- **Glossary terms added in CONTEXT.md:**
  - **Staging condition**: a predicate on the staging combatant, checked at play time.
  - **Fallback**: a Synergy card's non-synergy powers, which fire on expiry when unpaired.
  - **Combo effect**: the card's `synergy.effect`.
  - Existing entries to update: Combo pairing (both effects fire) and Slot expiry (fires fallback).
- **ADR 0001 amendment** (dated, in the same style as the existing amendment): conditions and combo effects are now expressible in the canonical contract. Decision 5's rejection now applies only to condition types that remain unsupported.
- **Canonical card contract.** The Synergy block gains two optional fields and keeps `effect` as the combo effect:

  ```json
  "synergy": {
    "conditions": [{ "type": "selfHpBelow", "threshold": 0.5 }],
    "fallback":   [{ "kind": "damage", "amount": 10 }],
    "effect":     { "kind": "damageAll", "amount": 8 },
    "expiresAfterTurn": 1
  }
  ```

  - **Condition kinds for now:**
    - `selfHpBelow { threshold }`: threshold is a fraction in (0, 1], and the condition holds when `hp < threshold × maxHp`.
    - `didNotDefendLastTurn`: no parameters.
  - All listed conditions must hold. An absent or empty list means no condition.
  - **New effect kind `damageAll { amount }`.** It damages every living enemy of the source through block, adding the source's strength. Enemies are snapshotted before the first hit, and each hit emits its own DamageDealt.
  - **Action or Synergy, not both.** A card has `action` or `synergy`, never both, and content validation rejects cards that have both. Both cost fields stay required.
- **Rules types:**
  - `SynergyDefinition` gains `conditions?` and `fallback?`.
  - `Effect` gains `damageAll`.
  - `SynergySlot` gains an optional `targetIndex`.
  - `RejectReason` gains `condition_unmet`.
  - `Combatant` gains `defendedLastTurn`. The existing, unused `defended` flag now means "defended during the current own turn".
  - `ComboFired` gains `pairedIndex` and `pairedCardId`, keeping its existing fields.
- **A single play gate.** One exported rules function decides whether a card can be played in a row, taking the state, actor, card, row, and combo scope. Checks run in this order:
  1. `row_unavailable`
  2. `insufficient_resource`
  3. `condition_unmet` (synergy row only)
  4. `combo_blocked`

  The rules engine's play resolution, per-card valid actions, and the session's intent validation all call it, replacing their three duplicated compositions. The enemy policy inherits it through valid actions.
- **Defend tracking.**
  - Any `defend` effect applied by a combatant sets their `defended` flag. `shieldTeam` does not count.
  - At the start of each combatant's own turn, `defended` moves into `defendedLastTurn` and resets.
  - `selfHpBelow` reads current HP at play time.
- **Staging.** The intent's `targetIndex` is stored on the slot when it names a living enemy. The synergy row's valid targets are the living enemies whenever the card's fallback or combo effect targets enemies.
- **Combo pairing.**
  - Both slots clear and ComboFired is emitted.
  - The held card's combo effect then resolves from its owner, at the held slot's target.
  - The pairing card's combo effect then resolves from the actor, at the intent's target.
  - Single-target effects fall back to the first living enemy.
- **Expiry.** A slot that expires by time emits SynergyExpired and then, if its owner is alive, applies the card's fallback from the owner. It targets the stored target if that enemy is still alive, otherwise the first living enemy. Replacement and fizzle emit their existing events with no fallback.
- **Battle view.**
  - Effect descriptions support `damageAll`.
  - The synergy summary reads as condition → fallback → combo.
  - `condition_unmet` flows through the existing disabled-reason path.
- **Card editor:**
  - The synergy mode's primary effect maps to `fallback`.
  - Its combo effect maps to `synergy.effect` and is required when Synergy is enabled. `attack_all` maps to `damageAll`.
  - `self_hp_below` and `did_not_defend_last_turn` map to the two canonical condition kinds. Other condition types keep a field-mapped "not supported yet" error.
  - Enabling both Action and Synergy is a field error.
  - Canonical validation in the editor mirrors content-catalog validation.
- **Content.** Two cards are appended to the card catalog; there are no deck changes. The catalog file has uncommitted user edits, which must be preserved.

  | Card | Condition | Fallback | Combo | Synergy cost | Expires after |
  |---|---|---|---|---|---|
  | Sharpshot (red) | `didNotDefendLastTurn` | `damage 9` | `damageAll 6` | 1 | 1 turn |
  | Fireball (red) | `selfHpBelow 0.5` | `damage 10` | `damageAll 8` | 2 | 1 turn |

  The numbers are starting points for playtesting.

## Testing Decisions

- **Tests check observable behaviour only**: resulting state, emitted events, valid actions and rejection reasons, or validation errors and round-tripped output. They must not check internal helpers. Each behaviour is written red first.
- **Seam 1: the rules engine** (resolve and per-card valid actions), driven from hand-built battle states and a card map.
  - Condition gating for both kinds, including the thresholds just above and just below 50%, and defended versus not defended on the previous turn.
  - `condition_unmet` in valid actions and in session rejection, with nothing spent.
  - The pairing player's condition is enforced.
  - Both combo effects fire, with their own sources and targets.
  - `damageAll` hits each living enemy through block.
  - Fallback on expiry: at the stored target, redirected when that target is dead, and not fired when there is no fallback, on replacement, or on fizzle.
  - Battle completion from fallback or combo damage.
  - The enemy policy skips a gated card.
  - Prior art: the combo, combo-fizzle, synergy-slots, valid-actions, enemy-policy and turn-flow tests.
- **Seam 2: content-catalog validation.**
  - Bad condition types, out-of-range thresholds, bad fallback effects, and action+synergy on one card each fail with an error naming the card.
  - The shipped Sharpshot and Fireball load.
  - Prior art: the content tests.
- **Seam 3: card editor conversion.**
  - Draft ↔ canonical round trip is lossless for conditions, fallback and combo.
  - Unsupported condition types and action+synergy produce field-mapped errors.
  - A saved editor card loads in the game catalog.
  - Prior art: the editor's card-draft tests and the canonical round-trip test.
- **Battle view model.** Effect descriptions get a small check. Prior art: the battle view model tests.

## Out of Scope

- Condition kinds beyond `selfHpBelow` and `didNotDefendLastTurn` (target HP, has status, ally staged). They stay editor-only and rejected at save.
- Archer and Mage decks. The user will author them.
- New battle-screen animations for combos or fallback beyond what existing events already drive. Showing whether each condition is currently met, beyond the greyed-out state.
- Rebalancing existing cards, and making the unused cost field optional for Synergy-only cards.
- Condition "OR" logic, and conditions on Action cards.

## Further Notes

- Blocked by `.scratch/turn-lifecycle-hooks/`. The defended-flag move at turn start is a turn-start step. Fallback-on-expiry lives in the turn-boundary expiry step. The damage-all effect applies the outgoing-damage status modifier.

- The enemy AI stages without a target, so its fallback always hits the first living enemy.
- A fallback that fires on another combatant's turn boundary and applies `defend` marks its owner as having defended. This is a rare edge, and is accepted as is.
