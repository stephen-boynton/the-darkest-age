# ADR 0016: Damage types are card tags; strength is melee only

Status: Accepted

## Context

Vulnerable makes a target take more damage of one kind ("+25% fire damage per stack"), so a damage hit needs a kind. Strength, the only outgoing damage bonus, applied to every hit, which reads wrong for fire.

## Decision

1. **A damage type is a card tag.** `fire`, `melee` and `ranged` are a closed damage-type subset of the authored `CARD_TAGS` (ADR 0010). Every `damage` and `damageAll` hit from a card (its action, either Roll branch, its combo version and its unpaired action) has every damage type the card carries. Damage effects carry no type of their own.
2. **Every damage-dealing card must carry at least one damage type.** `validateContent` and the card editor reject one that doesn't, so a new card can't silently skip strength or vulnerability.
3. **Strength applies only to `melee` cards.** Vulnerable applies to cards carrying its tag, which may be a damage type or the derived `damage` tag (every hit). A card with several matching tags adds their stacks together.

## Considered Options

- **Per-effect damage types** (`{ kind: 'damage', amount, type }`): lets one card deal 3 melee and 2 fire, but changes the effect schema, the editor and every damage call site, and no card needs it yet. Rejected for now. Moving to it later means retagging content.
- **Damage types as plain flavour tags, not required:** an untagged damage card would quietly lose strength and every typed vulnerability. Rejected.
- **Multiplying vulnerabilities across tags:** blows up quickly on multi-type cards and is harder to explain on a tooltip. Rejected for additive stacks.

## Consequences

The card editor has to edit tags (it rejected `tags` as an unknown field until now). Sharpshot loses strength scaling as a `ranged` card. No shipped deck changes, since strength comes only from Warden cards, whose damage cards are all melee.
