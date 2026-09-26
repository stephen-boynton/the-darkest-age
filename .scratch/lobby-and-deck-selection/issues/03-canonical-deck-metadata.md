# Canonical deck metadata

Type: grilling
Status: resolved

## Question

What shape does the player-facing deck metadata take in canonical `decks.json`, and how do content validation and the card editor change to match?

Canonical decks are currently `{ deckId: cardId[] }`. The editor already carries `display_name` / `deck_type` / description as editor-only draft state. Settle:
- The new entry shape (name, description, and whether `deck_type` is promoted too), and how `validateContent` enforces it.
- Migrating the 4 existing decks (`player_starter`, `enemy_starter`, `coop_skirmish`, `shared_skirmish`).
- The editor save/load round-trip, and the ADR 0001 / glossary updates ("editor-only draft state" no longer holds).

## Answer

Resolved 2026-09-26 (grilling).

- **Shape**: `decks.json` stays a keyed map, and each value becomes an object: `{ deckId: { name, description, deckType, cards } }`. All four fields are required. `name` and `description` must be non-empty strings. `deckType` is one of `player | enemy | both`. `cards` stays non-empty, and every id must resolve to a known card.
- **Naming**: keys use the camelCase convention of `cards.json` (`name`, `deckType`), not the editor's old `display_name` / `deck_type`.
- **Validation (`validateContent`)**: enforces the above. Rejects duplicate names (case-insensitive, trimmed). Rejects the legacy bare `cardId[]` value with an actionable error naming the deck. `catalog.decks` becomes `Map<id, { name, description, deckType, cards }>`, and `src/rules/battle.ts` reads `.cards`.
- **Deck type**: kept as a playtesting label only (the user will separate decks later, as a future decision). The lobby deck gallery shows it as a small tag and never filters or restricts by it.
- **Editor**: `DeckDefinition` / `DeckDoc` switch to the canonical keys (`name`, `deckType`, `description`), so there is no mapping layer and no drift. Save writes every field. Load reads the real metadata, and the defaulting in `canonicalDeckToDefinition` is removed. Editor validation matches the catalog: description required, name unique.
- **Migration**: a one-time hand edit, with no script and no legacy reader. Approved copy:

  | id | name | deckType | description |
  |---|---|---|---|
  | `player_starter` | Starter | player | Basic attacks, defends, and one Ember. The default solo player deck. |
  | `enemy_starter` | Enemy Starter | enemy | Basic attacks, defends, and one Ember. The default AI opponent deck. |
  | `coop_skirmish` | Co-op Skirmish | player | Adds Mend and Fire Strike for team play. |
  | `shared_skirmish` | Skirmish | both | Attack, defend, Ember, and Fire Strike. The default PvP deck. |

- **Docs**: ADR 0001 decision 4 amended in place (dated note). CONTEXT.md: **Canonical deck** updated, **Deck type** added.
