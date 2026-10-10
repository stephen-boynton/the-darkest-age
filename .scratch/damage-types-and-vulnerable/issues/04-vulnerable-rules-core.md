Status: ready-for-agent
Blocked by: 01

# 04: Vulnerable rules core

**What to build:** A **Vulnerable** status in the rules engine, verifiable through `resolve`.

The effect is `{ kind: 'vulnerable'; tag: CardTag; amount: number; duration: number }`. It targets one enemy, so it's enemy-aimed for targeting and **Taunt** (ADR 0015). It's allowed in actions, Roll branches and combo effects, like poison. Content validation requires a known tag, and amount and duration that are both positive integers.

Status state:
- A combatant holds one Vulnerable per tag, each with its own stacks and duration.
- Reapplying adds stacks, clamped like the other stacking statuses, and keeps the longer duration.
- It counts down at its owner's turn end, like Disarm and Taunt.
- Every per-tag key resolves to the single Vulnerable behaviour, using the resolver from ticket 01.

Damage pipeline: the target's statuses get a new `modifyIncomingDamage` hook next to `modifyOutgoingDamage` and `modifyBlockGain`. Order:
1. Base amount plus outgoing modifiers, clamped at 0.
2. Multiply by (1 + percentPerStack/100 × the sum of stacks of each Vulnerable whose tag the card has).
3. Round half up.
4. Trait immunity.
5. Block.
6. HP.

Vulnerable to the derived `damage` tag amplifies every damage hit. `damageAll` applies the multiplier per target. Poison ticks and **HP loss** never pass through the pipeline. `DamageDealt` carries only the final amount; there's no new event field.

The percentage per stack comes from `RulesConfig.vulnerablePercentPerStack`, defaulting to 25 when absent. Rules never read the settings file (ADR 0009). Wiring the setting through is ticket 05.

Spec: `../spec.md` (the Testing Decisions list the full `resolve` cases).

- [ ] Vulnerable applies with the right stacks and duration. Reapplying adds stacks and keeps the longer duration. It counts down at the owner's turn end and expires.
- [ ] Fire Vulnerable 2 makes a fire hit deal +50%, rounded half up (3 → 5 at +50%, 3 → 4 at +25%). It doesn't amplify a melee-only card.
- [ ] Fire and melee Vulnerable on one target add up for a card with both tags. Vulnerable to `damage` amplifies every hit.
- [ ] `damageAll` amplifies only the vulnerable targets.
- [ ] Combo versions, Roll branches and unpaired actions are amplified.
- [ ] Poison and HP loss are never amplified.
- [ ] The order is Strength first, then the multiplier, then trait immunity and block.
- [ ] A non-default `vulnerablePercentPerStack` in `RulesConfig` changes the result.
- [ ] A taunted combatant's `vulnerable` effect is forced onto the taunter.
- [ ] Content validation rejects an unknown tag and a non-positive or non-integer amount or duration.
