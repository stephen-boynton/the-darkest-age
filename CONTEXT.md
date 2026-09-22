# CONTEXT.md — The Darkest Age

## Layers

`Content` → `Rules` → `Session` → `Transport/Server`. The client receives authoritative views from the server; it never calls `resolve()` locally. See ARCHITECTURE.md for the full layer map.

## Ubiquitous language

- **Card (canonical)** — a content-catalog entry in `src/content/data/cards.json`: `id`, `name`, `colour`, `actionCost`, `synergyCost`, optional `exhaust`, `action` effects, optional `synergy` (`{ effect, expiresAfterTurn }`), plus `art_family`/`art_tier` metadata. Validated by `src/content/catalog.ts` (`validateContent`); consumed as `CardDefinition` by the rules engine.
- **Canonical content layout** — `src/content/data/cards.json`, `src/content/data/decks.json`, `src/art/`. The card editor reads/writes this layout directly (ADR 0001). `data/` and `art/base_cards/cut/` are legacy names only; deck editing also saves to the canonical decks.json (ticket 02).
- **Art-family identifier** — normalized, path-independent `{Family}_{tier}` contract in `src/content/art.ts`, shared by the editor, the asset-serving boundary, and the client. Discovery is deterministic and filters `copy` artifacts, hover-only files, arbitrary PNGs, and special assets such as card backs, which are available only through named roles (ADR 0002).
- **Asset-serving boundary** — the single node implementation of the public art URL contract (`src/server/art-serving.ts`, ADR 0003): `artUrlToFilename` decides path safety purely in `src/content/art.ts`; serving is constrained to canonical `src/art/` filenames, gives defined 404s for traversal/unknown/non-canonical requests, and is consumed identically by the editor dev middleware and production build.
- **Canonical deck** — a `decks.json` entry `{ deckId: cardId[] }`. Deck ids must resolve for every mode-spec combatant; empty decks and unknown card references are rejected. The editor's deck display name/type/description are editor-only draft state.
- **Editor draft** — the mutable card-editor form state (`CardDraft` in `src/card-editor/src/lib/card-draft.ts`). Converts to/from canonical cards; features the canonical contract cannot express are rejected with actionable validation errors, not dropped.
- **Content catalog** — the validated in-memory catalog the rules seam receives (`resolve(state, intent, cards)`).
- **Synergy slot / colour** — synergy staging keys off card `colour`; supported colours are red, blue, green.
- **Combo pairing** — playing a synergy card while a colour-matching slot is held by another living combatant pairs with it and fires immediately: the held slot's synergy effect executes with the held slot's owner (slot A owner) as source and their first living enemy as target, both slots clear, and a ComboFired event is emitted. `RulesConfig.comboScope` gates pairing: 'team' (default) requires shared teams; 'any' permits cross-team pairing; a scope-blocked pairing surfaces as `combo_blocked` on the synergy row in `getValidActions`.
- **Slot expiry** — a slot staged on turn T with `expiresAfterTurn` E survives through turn T+E and expires at that turn's boundary (when the turn number next exceeds T+E), emitting `SynergyExpired` and clearing the slot; expiry keys off turn numbers only, so activeIndex wraps from dead combatants cannot mis-time it.
- **Slot fizzle** — a staged combo's pairing condition is colour-match availability per scope plus both owners alive; when it stops holding before pairing (an owner dies, or the slot is colour-matched but no pairable partner remains under `comboScope`), `SynergyFizzled` is emitted for the affected slots and they are nulled. A slot with no colour match at all (freshly staged, waiting) is never fizzled for blocking.

## ADRs

- [ADR 0001 — Canonical content layout](docs/adr/0001-canonical-content-layout.md): editor saves cards and decks straight into `src/content/data/`; the legacy `data/` directory has been removed, and `art/base_cards/cut/` is a read-only presentational alias.
- [ADR 0002 — Art-family identifier contract](docs/adr/0002-art-family-identifier-contract.md): one pure contract module (`src/content/art.ts`) defines filename grammar, identifiers, variant roles, card-back role, and deterministic discovery for editor, serving, and client.
- [ADR 0003 — Asset-serving boundary](docs/adr/0003-asset-serving-boundary.md): path-safe serving constrained to canonical `src/art/` via `src/server/art-serving.ts`, shared by the editor dev middleware and production build; missing referenced assets fail the build, missing art falls back to the card back.
- [ADR 0004 — Integrated check workflow](docs/adr/0004-integrated-check-workflow.md): one supported command (`pnpm verify`) runs root and card-editor type checks, tests, content validation, asset checks, and production builds from a clean checkout; a repository-level integration test proves the editor → catalog → mode-spec → rules → client-art round trip and pins the bundle boundary (editor-only dependencies never enter rules or server bundles).
