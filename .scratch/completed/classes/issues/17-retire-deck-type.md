# 17: Retire Deck type

**What to build:** Deck type is gone. The class's player/enemy/both label is now the only "who is this for" label ([Class content schema](01-class-content-schema.md), [Editor class authoring](05-editor-class-authoring.md)).

- `deckType` leaves `decks.json`. A deck that still carries it fails `validateContent` with a migration message, the way the legacy bare card list does.
- The card editor's `loadCanonicalDecks` rejects a legacy `deckType` with the same message.
- The Deck type radio leaves the deck builder, and `deckType` leaves the deck draft, deck definition, canonical deck entry and `DECK_TYPES`. Saving a deck never writes `deckType`.
- The lobby's deck gallery loses its Deck type chip.
- In CONTEXT.md, remove the **Deck type** entry and its mention in **Canonical deck**.

**Blocked by:** 12 (Classes drive combatant stats)

**Status:** ready-for-agent

- [ ] Shipped `decks.json` has no `deckType`, and content validates
- [ ] Content test: a deck with `deckType` fails with the migration message
- [ ] Card-editor test: `loadCanonicalDecks` rejects a legacy `deckType` with the catalog's message
- [ ] The deck editor has no Deck type field, and deck round-trip tests pass without it
- [ ] The lobby deck gallery shows no Deck type chip
- [ ] CONTEXT.md no longer defines Deck type
