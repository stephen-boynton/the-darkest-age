# CONTEXT.md — The Darkest Age

## Layers

`Content` → `Rules` → `Session` → `Transport/Server`. The client receives authoritative views from the server; it never calls `resolve()` locally. See ARCHITECTURE.md for the full layer map.

## Ubiquitous language

- **Card (canonical)** — a content-catalog entry in `src/content/data/cards.json`: `id`, `name`, `colour`, `actionCost`, `synergyCost`, optional `exhaust`, `action` effects, optional `synergy` (`{ effect, expiresAfterTurn }`), plus `art_family`/`art_tier` metadata. Validated by `src/content/catalog.ts` (`validateContent`); consumed as `CardDefinition` by the rules engine.
- **Canonical content layout** — `src/content/data/cards.json`, `src/content/data/decks.json`, `src/art/`. The card editor reads/writes this layout directly (ADR 0001). `data/` and `art/base_cards/cut/` are legacy names only; deck editing also saves to the canonical decks.json (ticket 02).
- **Art-family identifier** — normalized, path-independent `{Family}_{tier}` contract in `src/content/art.ts`, shared by the editor, the asset-serving boundary, and the client. Discovery is deterministic and filters `copy` artifacts, hover-only files, arbitrary PNGs, and special assets such as card backs, which are available only through named roles (ADR 0002).
- **Canonical deck** — a `decks.json` entry `{ deckId: cardId[] }`. Deck ids must resolve for every mode-spec combatant; empty decks and unknown card references are rejected. The editor's deck display name/type/description are editor-only draft state.
- **Editor draft** — the mutable card-editor form state (`CardDraft` in `src/card-editor/src/lib/card-draft.ts`). Converts to/from canonical cards; features the canonical contract cannot express are rejected with actionable validation errors, not dropped.
- **Content catalog** — the validated in-memory catalog the rules seam receives (`resolve(state, intent, cards)`).
- **Synergy slot / colour** — synergy staging keys off card `colour`; supported colours are red, blue, green.

## ADRs

- [ADR 0001 — Canonical content layout](docs/adr/0001-canonical-content-layout.md): editor saves cards and decks straight into `src/content/data/`; the legacy `data/` directory has been removed, and `art/base_cards/cut/` is a read-only presentational alias.
- [ADR 0002 — Art-family identifier contract](docs/adr/0002-art-family-identifier-contract.md): one pure contract module (`src/content/art.ts`) defines filename grammar, identifiers, variant roles, card-back role, and deterministic discovery for editor, serving, and client.
