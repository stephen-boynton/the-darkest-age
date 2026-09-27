# 08: Canonical deck metadata in content and card editor

**What to build:** Every canonical deck carries a player-facing name, description, and deck type alongside its cards, and the card editor authors those fields directly. After this ticket, `decks.json` is the single source of what a player will later see in the deck gallery. See spec "Content layer: canonical deck shape" and "Card editor", and decision ticket 03.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Each `decks.json` value is `{ name, description, deckType, cards }`, still keyed by deck id; the four shipped decks are migrated by hand with the approved copy from the spec
- [x] `validateContent` rejects: missing/empty name or description, `deckType` not in `player | enemy | both`, empty `cards`, unknown card id, duplicate name (case-insensitive, trimmed)
- [x] A legacy bare card-id array is rejected with an error that names the deck
- [x] `catalog.decks` maps id → `{ name, description, deckType, cards }`; mode-spec deck ids must still resolve; rules read `.cards` so battles behave exactly as before
- [x] Deck type is a label only: nothing filters or restricts by it
- [x] Card editor deck definition/document use `name`, `deckType`, `description` with no mapping layer; old `display_name` / `deck_type` names and load-time defaulting removed
- [x] Editor load reads real metadata, save writes every field; editor validation requires a description and a unique name, matching the catalog
- [x] Tests: `content.test.ts` covers every rejection and the shipped `decks.json`; editor deck-store / deck-draft tests and the editor → catalog → rules round-trip tests use the new shape
- [x] `pnpm verify` passes
