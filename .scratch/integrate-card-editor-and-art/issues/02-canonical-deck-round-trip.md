# 02: Canonical deck round trip — deck editing with card-ID references

**What to build:** A content author edits a deck using canonical card IDs loaded from the same catalog the editor loads. Deck validation rejects empty decks and every unknown card reference; deletion operates on the same canonical data boundary as saving so deleted cards and decks cannot remain active in a second data directory. Runtime mode specifications continue to resolve decks through the validated catalog — the editor does not become a player-facing deckbuilder or mode-configuration system.

Demoable end to end: edit a deck in the editor, start a battle via a mode specification, and the saved deck resolves through the validated catalog.

**Blocked by:** 01 (canonical card round trip — editor save → catalog load).

**Status:** ready-for-agent

- [ ] Editor deck lists use canonical card IDs from the same catalog the game validates
- [ ] Empty decks and decks referencing unknown card IDs are rejected with actionable errors
- [ ] A saved deck round-trips through the validated catalog and resolves via a runtime mode specification
- [ ] Delete uses the canonical boundary; no parallel editor-only data directory remains active
- [ ] Editor API tests cover deck save/delete against isolated temporary data and unknown-reference rejection
