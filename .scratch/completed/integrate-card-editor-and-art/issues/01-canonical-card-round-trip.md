# 01: Canonical card round trip — editor save → catalog load

**What to build:** A content author edits a card in the card editor and saves it directly into the canonical card representation the content catalog consumes, with no manual copy or format conversion. The editor's draft conversion and validation seams adapt to the canonical card contract; unsupported fields/effects and duplicate card IDs are rejected with actionable errors, and conflict-aware save with expected-hash protection operates on canonical content. This ticket also includes the up-front inventory of the checked-in layout (existing `src/content/`/`src/art/` locations vs older editor conventions such as `data/cards` and `/art/base_cards/cut/`) that picks and documents the single canonical layout and any explicit temporary migration alias.

Demoable end to end: save a card in the editor, start the game, and the validated content catalog loads it — the card retains its identity, name, costs, colour, actions, synergy, and art metadata.

**Blocked by:** None (can start immediately).

**Status:** claimed

- [x] Editor load and save operate on the canonical card representation; no editor-owned parallel data store is written
- [x] A saved card round-trips through the validated content catalog with canonical ID preserved and no conversion step
- [x] Saved cards retain identity, name, costs, colour, actions, synergy, and art metadata
- [x] Cards with unsupported fields/effects or duplicate IDs are rejected with actionable editor validation errors
- [x] Expected-hash conflict protection returns deterministic status/error results on canonical content
- [x] The canonical layout decision (and any temporary compatibility alias) is documented
- [x] Editor API tests cover load/save against isolated temporary data, conflict protection, and absence of writes to a parallel editor-only data directory
