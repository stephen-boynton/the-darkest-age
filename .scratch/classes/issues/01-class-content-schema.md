# 01: Class content schema

Type: grilling
Status: resolved
Blocked by:

## Question

What exactly is a **Class** in canonical content?

- Where it's stored (for example `src/content/data/classes.json`, alongside cards and decks per ADR 0001), and how it's identified (id format and uniqueness of names).
- Its fields and their types: HP, energy amount, energy flavor name (singular only, or singular and plural? a default when absent?), hand draw amount, initiative bonus (integer? range? default 0?), name, description, small and large image references (with a placeholder fallback), default deck id, and the player/enemy/both label.
- Whether **Deck type** survives alongside the class label, merges into it, or retires.
- Validation rules in `validateContent` (`src/content/catalog.ts`): positive stats, the default deck must resolve, unknown fields are rejected, and so on.

## Answer

Resolved by grilling on 2026-09-27.

**Storage and identity.** Classes live in `src/content/data/classes.json`, alongside cards and decks (ADR 0001). The file is an object keyed by class id. Ids are snake_case keys, the same as deck ids. Names are unique ignoring case and surrounding whitespace, the same as decks.

**Fields**

| Field | Type | Rule |
|---|---|---|
| `name` | string | required, non-empty, unique ignoring case |
| `description` | string | required, non-empty |
| `classType` | `player` \| `enemy` \| `both` | required; descriptive only, never restricts seats |
| `maxHp` | integer | required, ≥ 1, no cap |
| `energy` | integer | required, ≥ 1, no cap |
| `energyName` | string | **optional**, singular only (shown as "Rage 2/3"); when absent it displays as "Energy"; when present it must be non-empty |
| `handDraw` | integer | required, ≥ 1, no cap; the opening hand and each turn's draw |
| `initiativeBonus` | integer | required, any sign, no range check (stored only; turn order sets a range later) |
| `defaultDeck` | deck id | required, must resolve to a canonical deck |
| `smallImage`, `largeImage` | string | optional; a canonical `src/art/` filename, checked for filename safety only (no separators, `..` or `:`, ends in `.png`; see Editor class authoring: `artUrlToFilename` is stricter) and not checked on disk; an absent or missing file shows the placeholder, like card art falling back to the card back (ADR 0003) |

**Validation (`validateContent`).**
- Unknown fields on a class are rejected.
- At least one class is required, with a "No classes: add at least one class in the card editor" style error.
- A `defaultDeck` that doesn't resolve fails validation.
- Class references from mode specs and from the added-enemy default are **strict**: a missing class fails validation, with no fallback.
- The editor enforces two deletion guards: it won't delete a class that a mode spec or the added-enemy default names, and it won't delete a deck that is some class's `defaultDeck`. How it surfaces them belongs to Editor class authoring.

**Deck type retires.** The class label takes over the "who is this for" job. `deckType` is removed from `decks.json`, and validation rejects it as a legacy field with a migration message, as it does for the legacy bare card list. `defaultDeckFor` and its Deck-type fallback go away, because every seat's deck now comes from its class. The deck-override picker lists every deck.
