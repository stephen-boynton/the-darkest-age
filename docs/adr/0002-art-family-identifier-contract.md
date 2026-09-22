# ADR 0002: Art-family identifier contract

Date: 2026-09-27
Status: Accepted

## Context

The art catalog in `src/art/` is a flat directory of PNGs with duplicates
(`Attack_Card_1 copy 2_emblem_text_panel.png`), hover/text-panel variants,
untiered special files (`Back_Card_*`, `Card_Level_*`), and the occasional
arbitrary PNG. The editor's art picker previously inferred selectable choices
with an ad-hoc regex inside editor-only code, and the client had no way to
resolve the same assets. Serving and client presentation (tickets 04/05) need
one shared, deterministic contract.

## Decision

1. **One shared contract module.** `src/content/art.ts` is pure and
   dependency-free (no node or browser APIs) and is imported verbatim by the
   editor (`src/card-editor/src/lib/api.ts`, `src/card-editor/src/lib/art.ts`),
   the asset-serving boundary, and the client. A selected family/tier
   therefore resolves to the same identifier and URL everywhere.
2. **Filename grammar.** Canonical filenames are:
   - `{Family}_{tier}_{emblem_text_panel|text_panel}.png` — family/tier card art
   - `{Family}_{emblem_text_panel|text_panel}.png` — untiered special asset
   - `Family` is path-safe: `/^[A-Za-z0-9][A-Za-z0-9_-]*$/`.
   - Canonical families are `{Element}_Card` (e.g. `Attack_Card`); the tier is
     the last numeric segment before the suffix. No file extension other than
     `.png` is art.
3. **Identifier.** The normalized, path-independent identifier is
   `{Family}_{tier}` (e.g. `Attack_Card_1`), built by `artIdentifier` and
   parsed back by `parseArtIdentifier`. Identifiers never contain local paths
   or variant suffixes.
4. **Named roles.** Variants are addressed by role: `emblem` (card
   face/emblem) and `hover` (hover/text panel) via `variantUrl(family, tier,
   role)`. The card back (`Back_Card_*`) is exposed only through the explicit
   `cardBackUrl()` / `CARD_BACK_FAMILY` role; other untiered files
   (e.g. `Card_Level_*`) are reported as `specialFamilies` and are never
   selectable card art.
5. **Deterministic discovery.** `discoverArtCatalog(filenames)` parses,
   filters, deduplicates, and sorts with results depending only on the
   filename list, never on filesystem enumeration order:
   - `copy` artifacts, arbitrary PNGs, malformed names, and non-png files are excluded
   - hover-only files are kept in `entries` but excluded from `selectable`
   - selectable base art = entries with an emblem
   - sorting is code-unit order of family, then tier (locale-independent)
6. **URLs.** Public art URLs use the `/art/base_cards/cut/` prefix
   (ADR 0001 presentational alias), built only by the contract's URL helpers.
   URL builders return `null` instead of building a URL for path-unsafe
   input; callers fall back to the card back.

## Consequences

- Editor art picking, dev-server serving, and client rendering share one
  grammar and one sorting rule; adding a copied file cannot change which art
  an identifier resolves to.
- Tests: `test/art-catalog.test.ts` (parsing, sorting, dedupe, exclusions,
  special assets, malformed names, URL builders) and the editor's
  `src/card-editor/src/lib/api.test.ts` (directory-backed discovery,
  including missing directories).
- Tickets 04 (asset serving) and 05 (client presentation) consume this
  module directly rather than re-implementing filename logic.
