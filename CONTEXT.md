# CONTEXT.md — The Darkest Age

## Layers

`Content` → `Rules` → `Session` → `Transport/Server`. The client receives authoritative views from the server; it never calls `resolve()` locally. See ARCHITECTURE.md for the full layer map.

## Ubiquitous language

- **Card (canonical)** — a content-catalog entry in `src/content/data/cards.json`: `id`, `name`, `colour`, `actionCost`, `synergyCost`, optional `exhaust`, `action` effects, optional `synergy` (`{ effect, expiresAfterTurn }`), plus `art_family`/`art_tier` metadata. Validated by `src/content/catalog.ts` (`validateContent`); consumed as `CardDefinition` by the rules engine.
- **Canonical content layout** — `src/content/data/cards.json`, `src/content/data/decks.json`, `src/art/`. The card editor reads/writes this layout directly (ADR 0001). `data/` and `art/base_cards/cut/` are legacy names; deck migration is pending (ticket 02).
- **Editor draft** — the mutable card-editor form state (`CardDraft` in `src/card-editor/src/lib/card-draft.ts`). Converts to/from canonical cards; features the canonical contract cannot express are rejected with actionable validation errors, not dropped.
- **Content catalog** — the validated in-memory catalog the rules seam receives (`resolve(state, intent, cards)`).
- **Synergy slot / colour** — synergy staging keys off card `colour`; supported colours are red, blue, green.

## ADRs

- [ADR 0001 — Canonical content layout](docs/adr/0001-canonical-content-layout.md): editor saves cards straight into `src/content/data/cards.json`; legacy `data/` and `art/base_cards/cut/` are read-only aliases.
