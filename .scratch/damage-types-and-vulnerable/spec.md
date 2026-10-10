Status: ready-for-agent

## Problem Statement

All damage is the same kind. A card can't make a target take more damage of one kind, so there's no way to build a combatant around building up a weakness and then hitting it hard. Pyrotechnik in particular has no way to ramp: its fire cards hit for the same amount at the start of a battle as at the end. Strength also boosts every hit, including fire, which reads wrong for a physical buff. The `fire` and `melee` tags exist in the closed tag list but no card carries them. The card editor can't edit tags at all: it rejects `tags` as an unknown field.

## Solution

Introduce **Damage types** (ADR 0016): `fire`, `melee` and the new `ranged` are authored **Card tags**. Every card that deals damage must carry at least one, and every `damage`/`damageAll` hit from the card has all of the card's damage types.

Add a **Vulnerable** status, applied to one enemy by a `vulnerable { tag, amount, duration }` effect. A combatant holds one Vulnerable per tag, each with its own stacks and duration. Each stack makes hits from cards with that tag deal a further percentage more damage. The percentage is the `vulnerablePercentPerStack` **Setting**, default 25, editable on the CMS Settings page. Stacks add: 2 stacks is +50%, and a card whose tags match several Vulnerable statuses adds all their stacks. Vulnerable to the derived `damage` tag means every damage hit is amplified.

Make **Strength** apply only to hits from `melee` cards.

Tag every damage card in the content. Give the card editor tag editing and a Vulnerable effect editor. Add a **Kindle** card to the Pyrotechnik deck, and teach the **Turn planner** to value Vulnerable.

Example: Pyrotechnik plays Kindle on an enemy (Fire Vulnerable 2 for 2 turns). Until it wears off, every fire hit on that enemy deals 50% more damage. Playing Kindle again makes it 4 stacks (+100%) and keeps the longer duration.

## User Stories

1. As a Pyrotechnik player, I want to make an enemy vulnerable to fire, so that my later fire attacks on it hit harder.
2. As a Pyrotechnik player, I want Vulnerable to stack when I reapply it, so that I can build up a target and then hit it very hard.
3. As a player, I want 2 stacks of Fire Vulnerable to mean +50% fire damage, so that the bonus is easy to work out.
4. As a player, I want reapplying Vulnerable to keep the longer of the two durations, so that a short reapplication never shortens an existing one.
5. As a player, I want Vulnerable to cover the target's next N turns (counting down at the end of the target's turn), so that a short duration isn't wasted when the target acts right after me.
6. As a player, I want a target to hold Fire Vulnerable and Melee Vulnerable at the same time, each with its own stacks and duration, so that a fire ally and a melee ally can each set up their own damage type.
7. As a player, I want a card that is both fire and melee to add up every matching Vulnerable stack on the target, so that mixed-type cards reward both setups.
8. As a player, I want Vulnerable to `damage` to amplify every damage hit, so that a generic "expose" card is possible.
9. As a player, I want ally fire attacks to benefit from my Fire Vulnerable on their target too, so that the team can combine attacks on one enemy.
10. As a player, I want Vulnerable to amplify `damageAll` hits on each vulnerable target, so that attack-all cards stay consistent with single-target ones.
11. As a player, I want Vulnerable to amplify hits from a card's action, its Roll branches, its **Combo version** and its unpaired action alike, so that how a card was played never changes its damage type.
12. As a player, I want the bonus applied after strength, so that strength also gets amplified.
13. As a player, I want fractional damage rounded half up (3 → 3.75 → 4), so that one stack still matters on small hits.
14. As a player, I want the amplified hit to count against **Block** and **Trait** immunity as one hit, so that existing defences behave the same as before.
15. As a player, I want poison and **HP loss** never amplified, so that Vulnerable only affects real damage, consistent with how the game already defines damage.
16. As a Warden player, I want strength to boost only my melee attacks, so that strength reads as physical power.
17. As a player, I want strength not to boost fire or ranged hits, so that the damage types mean something.
18. As a player, I want to see a "Fire Vulnerable 2" status chip on a combatant, with its remaining turns, so that I know who is set up.
19. As a player, I want the status tooltip to say "Takes +50% fire damage", so that I can see the actual bonus without doing the maths.
20. As a player, I want Kindle's card text to read "Make the target vulnerable to fire (2) for 2 turns", so that I know what the card does before playing it.
21. As a player, I want the battle log to show the final, amplified damage, so that the numbers I see match the HP lost.
22. As a player facing an AI Pyrotechnik, I want the AI to deliberately stack Vulnerable before using its fire attacks, so that the class plays the way it's designed to.
23. As a designer, I want to tick a card's tags in the card editor, with damage types grouped under a "Damage type" heading, so that I can classify cards without editing JSON.
24. As a designer, I want the derived `damage` tag shown read-only on cards that deal damage, so that I can see it without being able to author it.
25. As a designer, I want a validation error when a damage card has no damage type, so that no new card silently misses strength and Vulnerable.
26. As a designer, I want to author a `vulnerable` effect with a tag dropdown (damage types first, then "All damage"), an amount and a duration, so that I can make new vulnerability cards in the CMS.
27. As a designer, I want to set the Vulnerable percentage per stack on the Settings page (a whole number from 1 to 100), so that I can tune the mechanic without code changes.
28. As a designer, I want the editor to load and save cards that carry tags, so that the tagging pass doesn't lock existing cards out of the editor.
29. As a designer, I want content validation to reject a `vulnerable` effect with an unknown tag, a non-positive amount or a non-positive duration, so that broken cards never reach a battle.
30. As a designer, I want every existing damage card tagged correctly (see Implementation Decisions), so that strength and Vulnerable work on shipped content from day one.
31. As a designer, I want Kindle in the Pyrotechnik deck and a balance preset run afterwards, so that I can see how Vulnerable moves win rates.
32. As a developer, I want Vulnerable to sit in the existing status behaviour table with a new incoming-damage hook, so that the next status that changes incoming damage plugs in the same way.
33. As a developer, I want replays to stay deterministic with the Vulnerable percentage supplied through `RulesConfig`, so that Rules never read the settings file.

## Implementation Decisions

- **Damage-type tags.** `ranged` is added to the closed `CARD_TAGS` list. A closed `DAMAGE_TYPES` subset (`fire`, `melee`, `ranged`) is exported alongside it. `validateContent` rejects a card whose `cardTags` include `damage` but no damage type. ADR 0010's derived/authored split is unchanged: `damage` stays derived.
- **Tagging content:**
  - `melee`: Attack, Wild Swing, Reckless Blow, Slash, Impale, Orc Smash, Master Strike, Mortal Blow, Opportunity Attack, Bite, Royal Bite, Ensnare.
  - `fire`: Fireball, Blister, and Aflame (poison only, so the tag is flavour).
  - `ranged`: Sharpshot.
- **Vulnerable effect:** `{ kind: 'vulnerable'; tag: CardTag; amount: number; duration: number }`.
  - It targets one enemy, so it's an enemy-aimed effect for targeting and **Taunt** (ADR 0015).
  - It's allowed in actions, Roll branches and combo effects, like poison.
  - Validation: a known tag, and amount and duration both positive integers.
- **Vulnerable state.** Statuses are keyed by kind on the combatant. Vulnerable uses one entry per tag, under a key of the form `vulnerable:<tag>` (e.g. `vulnerable:fire`).
  - Reapplying adds stacks, clamped like the other stacking statuses, and keeps the longer duration.
  - The status counts down at its owner's turn end, like Disarm and Taunt.
  - Behaviour lookup must resolve every `vulnerable:<tag>` key to the Vulnerable behaviour, so status-table lookups can't simply index by the raw key any more. Planner transposition and belief-state keys already derive from statuses and pick this up without changes.
- **Damage pipeline.** The damage path gets the attacking card's tags (`cardTags`), and the target's statuses get a new `modifyIncomingDamage` hook next to `modifyOutgoingDamage` and `modifyBlockGain`. Order:
  1. Base amount + outgoing modifiers. Strength only when the card has `melee`. Clamp at 0.
  2. × (1 + percentPerStack/100 × Σ stacks of each Vulnerable whose tag the card has).
  3. Round half up.
  4. Trait immunity (`firstDamageImmunity`).
  5. Block.
  6. HP.

  `damageAll` applies step 2 per target. Poison ticks and HP loss never enter this pipeline. The `DamageDealt` event carries only the final amount; no new event field.
- **Settings.** `vulnerablePercentPerStack` is added to the settings file, `validateSettings` (an integer from 1 to 100, default 25) and `RulesConfig`. Rules read it only through `RulesConfig` (ADR 0009). It must reach every place a battle is built: server, balance CLI and replay.
- **Turn planner:**
  - Position scoring credits remaining Vulnerable on enemies under `statusValue`, as strength is credited on allies. A suitable measure is stacks × remaining duration.
  - Effect valuation of a `vulnerable` effect mirrors poison and strength.
  - Expected incoming damage applies the Vulnerable multiplier for the attacking card's tags, and adds enemy strength only for `melee` cards.
- **AI profiles.** The `rules` profile needs no change beyond legal targeting.
- **Client view model:**
  - Status chips read "<Tag> Vulnerable <stacks>" (e.g. "Fire Vulnerable 2"), with `damage` shown as "Vulnerable to all damage", plus the remaining turns.
  - The tooltip reads "Takes +N% <tag> damage", with N computed from the configured percentage.
  - Card text reads "Make the target vulnerable to <tag> (<amount>) for <duration> turn(s)".
  - The client gets the percentage from the existing settings it already reads at startup.
- **CMS card editor:**
  - `tags` becomes a canonical field that round-trips through the editor draft.
  - The card form gets a tag checkbox group, with damage types under a "Damage type" heading.
  - The derived `damage` tag is shown read-only when the card's effects deal damage.
  - A missing damage type surfaces as a field error.
  - A `vulnerable` effect option gets a tag dropdown, an amount and a duration.
- **CMS settings page:** a "Vulnerable % per stack" number field.
- **Content:**
  - A new **Kindle** card: `actionCost` 1, action `[vulnerable { tag: fire, amount: 2, duration: 2 }]`, tagged `fire`.
  - It replaces one Aflame in the `pyrotechnik` deck.
  - The art family can fall back to the card back until art exists.
- **Docs.** CONTEXT.md already defines **Vulnerable**, **Damage type** and **Strength**, and ADR 0016 records the decision. Update CONTEXT.md if any behaviour changes during implementation.

## Testing Decisions

- **Good tests assert external behaviour only:** HP, block, statuses and events after cards resolve, validation messages, rendered text, and the planner's chosen play. They never assert internal helper calls or the status key format.
- **Main seam: the rules engine (`resolve`).** Cases:
  - Vulnerable applies with the right stacks and duration.
  - Reapplying adds stacks and keeps the longer duration.
  - It counts down at the owner's turn end, and expires.
  - Fire Vulnerable 2 makes a fire `damage` hit deal +50%, rounded half up (e.g. 3 → 5 at +50%, 3 → 4 at +25%).
  - It doesn't amplify a melee-only card.
  - Fire and melee Vulnerable on one target add up for a card with both tags.
  - Vulnerable to `damage` amplifies every hit.
  - `damageAll` amplifies only the vulnerable targets.
  - Combo versions, Roll branches and unpaired actions are amplified.
  - Poison and HP loss are never amplified.
  - Order: strength first, then the multiplier, then trait immunity and block.
  - Strength adds to melee hits and not to fire or ranged hits.
  - A non-default `vulnerablePercentPerStack` in `RulesConfig` changes the result.
  - A taunted combatant's `vulnerable` effect is forced onto the taunter.
- **Content validation:**
  - A damage card without a damage type is rejected.
  - A `vulnerable` effect with an unknown tag or bad amount/duration is rejected.
  - The shipped content validates.
  - `ranged` is accepted.
- **Settings validation:** a default is applied, and out-of-range or non-integer values are rejected.
- **Turn planner:**
  - Given a hand with Kindle and a fire attack, and enough energy, the planner plays Kindle before the attack on the same target.
  - Scoring credits remaining Vulnerable on enemies.
- **Client view model:** status chip label and tooltip text, and the card text for `vulnerable`.
- **CMS:**
  - The card draft round-trips `tags` and a `vulnerable` effect.
  - The missing damage type error appears.
  - The settings draft round-trips the new field.
- **Balance:** the smoke run over shipped presets still passes. Run a Pyrotechnik preset and note the result in the final ticket.
- **Prior art:**
  - `status-effects.test.ts` (strength, frail, disarm), `taunt.test.ts`, `class-traits.test.ts` (immunity ordering), `hp-loss.test.ts`, `sharpshot-fireball.test.ts` (damageAll), `combo-effects.test.ts`, `roll.test.ts`.
  - `card-tags.test.ts` and `content.test.ts` for validation, and `settings.test.ts`.
  - `turn-planner.test.ts` and `ai-profiles.test.ts`, and `battle-view-model.test.ts`.
  - `card-editor-canonical-round-trip.test.ts` and the CMS lib tests (card-draft, card-stats, settings-draft).

## Out of Scope

- Resistance ("takes less damage"), whether as its own status or as negative stacks.
- A `vulnerableAll` effect, or applying Vulnerable to self or allies.
- Damage types per effect (one card dealing several types of damage from different effects); see ADR 0016.
- A stack cap on Vulnerable.
- A damage breakdown in the battle log.
- Further Pyrotechnik cards or retuning beyond Kindle and one balance run.

## Further Notes

- Every decision here was confirmed with the user in the design session that produced ADR 0016 and the CONTEXT.md entries for Vulnerable, Damage type and Strength.
- The user confirmed the test seams: existing seams only, with `resolve` as the main one.
- **Balance impact:**
  - Melee-only strength doesn't change any shipped deck, because strength comes only from Warden cards, whose damage cards are all melee.
  - Sharpshot loses strength scaling but isn't in any deck.
  - Kindle is the only deck change.
- **Replay.** Changing `vulnerablePercentPerStack` changes how recorded battles replay, the same as the initiative and AI settings.
