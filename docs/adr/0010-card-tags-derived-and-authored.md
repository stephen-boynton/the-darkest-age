# ADR 0010: Card tags: mechanical tags are derived, flavour tags are authored

Status: Accepted

## Context

The Disarm status stops a combatant from playing any card that deals damage, so Rules need to classify cards. More "if a card has X, do Y" rules are expected. A card's effects already say whether it deals damage (`damage` or `damageAll` in its action, a Roll branch, its combo effect or its fallback). A hand-written tag that says the same thing can drift from the effects: a designer adds a damage effect, forgets the tag, and the card slips past Disarm.

## Decision

1. **A closed tag list.** `CARD_TAGS` in `src/rules/tags.ts` is an `as const` string array, and `CardTag` is its element type. There are no TypeScript enums.
2. **Mechanical tags are derived.** `DERIVED_TAGS` (currently `damage`) are computed from a card's effects by `cardTags(card)` and are never written in `cards.json`. `validateContent` rejects a card that authors one.
3. **Other tags are authored.** `CardDefinition.tags` holds tags that effects can't express (flavour such as a future `weapon` or `spell`). They must be known and listed at most once. `cardTags` returns derived ∪ authored, and rules ask `hasTag(card, tag)`.
4. **Rules consult tags at the single play gate.** Disarm is `actor.statuses.disarm && hasTag(card, 'damage')` → `disarmed` in `playGate`, so valid actions, intent validation and both AI profiles agree.

## Considered Options

- **Authored only:** simplest, but a forgotten tag silently breaks a rule. Rejected.
- **Authored, validated against effects:** no drift, but every designer has to write a tag the validator could have written for them. Rejected in favour of deriving it.
- **Check effect kinds inline at each rule:** works for one rule, but scatters "what counts as damage" across the codebase. Rejected.

## Consequences

No authorable tags exist yet, so `tags` is validated plumbing only, and the card editor has no tag picker until the first flavour tag is named. Adding a derived tag changes which cards existing rules match without touching content.
