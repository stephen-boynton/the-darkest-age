# Integrate Card Editor and Art Assets

**Status:** `ready-for-agent`

## Problem Statement

Content authors currently have a standalone Svelte card editor and a large art catalog, but the editor is not connected to the game's canonical content catalog or runtime asset contract. The editor reads and writes its own data locations and URL conventions, while the game loads validated content from its runtime content layer and the client has not yet established card-art presentation.

As a result, a card or deck can appear valid in the editor but fail when loaded by the authoritative content catalog, use incompatible effect or field shapes, or reference art that is unavailable in a packaged build. Art-family discovery can also treat duplicate `copy` files and special assets such as card backs as ordinary card art. Developers must understand and maintain multiple implicit pipelines, and a clean checkout cannot prove that authoring, validation, serving, and client rendering work together.

## Solution

Make the card editor and art catalog first-class parts of the repository while preserving the game's content/rules/session/client boundaries. Establish one canonical representation for authored cards and decks, have the editor save directly into that representation, and have the content catalog validate and load it without a manual copy or conversion step. Keep mode specifications and authoritative rules behavior in their existing runtime-owned boundary.

Define a single art-family/tier identifier contract shared by the editor, asset-serving boundary, and client. Serve only canonical, path-safe assets; deterministically ignore duplicate artifacts and special files that are not selectable card art; and provide stable missing-art and card-back fallbacks. Integrate the editor's development and production lifecycle with the repository workflow without importing browser-only editor code into the pure rules engine. Add a client presentation seam that renders canonical card metadata and selected art from authoritative server views.

## User Stories

1. As a content author, I want to edit a card in the card editor and save it directly to the canonical card representation, so that the game can load the result without a manual copy or format conversion.
2. As a content author, I want to edit a deck using canonical card IDs, so that the deck consumed by the game is the same deck I validated in the editor.
3. As a content author, I want editor validation to report fields and effects that the authoritative content catalog rejects, so that invalid content is fixed before startup.
4. As a content author, I want a saved card to retain its identity, name, costs, colour, actions, synergy, and art metadata, so that editing does not silently discard runtime behavior or presentation information.
5. As a content author, I want to see a clear save error when a card or deck conflicts with a newer version, so that I do not overwrite another author's work.
6. As a content author, I want deletion to use the same canonical data boundary as saving, so that deleted cards and decks cannot remain accidentally active in a second data directory.
7. As a content author, I want the editor to load the same catalog that the game validates, so that editor lists and runtime lists cannot drift.
8. As a content author, I want art-family discovery to list only valid family/tier entries, so that duplicate files, hover-only panels, arbitrary PNGs, and special card backs do not create misleading choices.
9. As a content author, I want art families and tiers to sort deterministically, so that the same repository produces the same editor choices on every machine.
10. As a content author, I want a selected art family and tier to produce the same identifier and URL in the editor and the game client, so that a preview matches the eventual in-game card.
11. As a content author, I want missing or unavailable art to be visible as a deterministic fallback rather than a broken image, so that I can identify incomplete content before release.
12. As a content author, I want the card editor to run through the supported repository development workflow, so that I do not need undocumented working directories, ignored files, or a separately maintained server.
13. As a content author, I want the editor's production build to include or reference the same asset contract as development, so that content previews do not break after deployment.
14. As a game developer, I want one documented source of truth for cards and decks, so that new content work does not create another parallel data pipeline.
15. As a game developer, I want the content catalog to load editor-authored cards and decks through its existing validation boundary, so that invalid content fails fast before a game starts.
16. As a game developer, I want canonical IDs to remain stable across editor, deck definitions, catalog loading, battle construction, and client views, so that card references do not need translation tables.
17. As a game developer, I want editor-only persistence and UI dependencies kept outside the pure rules bundle, so that browser APIs, filesystem APIs, and Svelte code cannot leak into deterministic simulation.
18. As a game developer, I want the rules engine to receive an injected validated catalog, so that it remains independent of filesystem access and editor implementation details.
19. As a game developer, I want cards with unsupported effects or malformed fields to be rejected with actionable errors, so that the authoritative rules contract remains the final authority.
20. As a game developer, I want runtime-owned mode specifications to continue resolving decks through canonical IDs, so that integrating the editor does not weaken battle setup validation.
21. As a game developer, I want asset lookup to be path-safe and constrained to the canonical art root, so that URL requests cannot read arbitrary repository files.
22. As a game developer, I want duplicate art artifacts to have deterministic handling, so that adding a copied file cannot change which art an identifier resolves to.
23. As a game developer, I want card-back and other special assets to have explicit roles, so that they are available where appropriate without being mistaken for selectable family/tier art.
24. As a game developer, I want missing assets and unsupported asset variants to have stable status behavior, so that development, tests, and production agree about failures.
25. As a game developer, I want the asset pipeline to preserve useful hover, emblem, and card-back presentation variants without making the family/tier identifier ambiguous, so that presentation can choose the correct variant deliberately.
26. As a game developer, I want the client to render a card using server-provided card metadata and art identifiers, so that presentation does not simulate rules or invent content locally.
27. As a game player, I want cards shown in my hand and other card views to display their authored art, so that card identity and gameplay choices are understandable at a glance.
28. As a game player, I want cards without art metadata to render with a defined fallback or card back, so that the interface remains usable for incomplete or legacy content.
29. As a game player, I want a missing asset in a packaged build to degrade consistently, so that the client does not expose a broken or unsafe URL.
30. As a game player, I want the client to continue receiving authoritative card information from the server, so that visual art integration cannot change the rules or reveal data that the server did not provide.
31. As a release engineer, I want a production build to package or explicitly serve every canonical asset referenced by valid content, so that a clean deployment does not depend on local source directories.
32. As a release engineer, I want root-level checks and card-editor checks to run together, so that content, asset serving, editor behavior, and client integration are validated as one supported workflow.
33. As a release engineer, I want a clean checkout to start the documented development workflow without ignored local data, so that repository setup is reproducible for contributors and CI.
34. As a maintainer, I want ownership boundaries between editor-only code, content, rules, server, and client documented, so that future contributors know where a change belongs.
35. As a maintainer, I want compatibility behavior for the existing editor data and URL conventions to be explicit during migration, so that existing content and tests are not silently broken.
36. As a maintainer, I want cross-boundary validation to catch stale, malformed, duplicated, or missing card/deck/art content before runtime, so that later content authoring remains dependable.

## Implementation Decisions

- The canonical authored content representation will be the representation consumed by the validated content catalog. Cards and decks will not have a second editor-owned source of truth or require a post-save conversion step.
- Canonical card IDs are the stable join key across editor drafts, card definitions, deck entries, catalog validation, runtime battle construction, server-provided views, and client presentation.
- The editor's draft conversion and validation seams will be adapted to the canonical card and deck contracts rather than duplicating runtime validation logic. Editor validation may provide earlier and more contextual feedback, but authoritative catalog validation remains the final gate.
- Card fields and effect variants unsupported by the authoritative rules/content contract will be rejected clearly. Integration will not broaden rules behavior merely to accept legacy editor data.
- Deck validation will verify non-empty decks and that every referenced card ID exists in the canonical card catalog. Runtime mode specifications will continue to resolve decks through the validated catalog.
- Mode specifications and battle setup remain runtime-owned. The editor integration will not turn the authoring tool into a player-facing deckbuilding or mode-configuration system.
- The content catalog will continue to be loaded and validated at the content boundary, cached only after successful validation, and injected into rules consumers. The pure rules layer will not read editor files, art files, URLs, or the filesystem.
- The repository will expose one deliberate editor/runtime boundary. Editor-only Svelte, Vite, filesystem, and persistence concerns stay on the editor/application side; the server and rules bundles must not import them.
- The existing conflict-aware save behavior remains part of the editor contract. Saves and deletes must operate on canonical content, preserve expected-hash protection, and return deterministic status/error results.
- Art is identified by a normalized family/tier contract, with explicit variant roles for the card face/emblem, hover/text panel, and card back where applicable. The identifier must not depend on a local absolute path or an incidental filename suffix.
- Art discovery accepts only canonical family/tier filename patterns and explicitly excludes `copy` artifacts, hover-only files when discovering selectable base art, arbitrary PNGs, and special files without a family/tier such as card backs. Special assets remain available through named roles rather than being inferred as normal card art.
- Art discovery and duplicate handling are deterministic: normalization, filtering, sorting, and selection rules are documented and produce the same result regardless of filesystem enumeration order.
- Asset serving uses an explicit URL boundary constrained to the canonical art root. Traversal attempts, absolute-path tricks, unknown files, and unsupported extensions do not expose arbitrary files and have defined not-found behavior.
- Development middleware and production/static build behavior will implement the same public asset URL contract. The build must either package the canonical assets or fail validation when a referenced asset cannot be packaged; it must not depend on ignored local files.
- Missing or invalid art metadata has a defined client fallback. A valid card remains renderable without art, using the agreed fallback/card-back treatment rather than a broken image URL. The fallback is presentation-only and does not alter card rules.
- The client card presentation seam consumes authoritative card metadata and resolved art identifiers/URLs. It does not call the rules resolver, load content from the filesystem, or invent card definitions in the browser.
- The editor, content catalog, asset-serving boundary, and client will share the same resolution semantics. Any migration alias for existing data paths or URL paths must be temporary, explicit, and covered by compatibility tests rather than silently maintaining two sources of truth.
- Repository commands will provide a supported way to run the editor alongside the game development/build workflow, while keeping browser-only dependencies out of server and rules compilation.
- Documentation will record the source of truth, ownership boundaries, public asset URL contract, supported commands, migration/compatibility behavior, fallback behavior, and extension points for future content.

## Testing Decisions

- The primary integration seam is the canonical content-and-asset boundary: start with editor-authored card/deck data and art metadata, pass it through persistence and catalog validation, then resolve the corresponding client-facing asset contract. This is the highest seam that proves the feature without testing private implementation details. Existing pure draft, API, catalog, and client seams should be reused rather than adding a new cross-layer test harness.
- Tests will assert external behavior and stable contracts: saved output, validation results, catalog contents, asset response/status and MIME behavior, public URLs, rendered fallback behavior, build artifacts, and supported commands. They will not assert internal helper calls, component markup structure beyond accessible behavior, or filesystem enumeration order.
- Content-catalog tests will cover a valid editor-authored card/deck round trip, canonical ID preservation, unsupported fields/effects, duplicate card IDs, empty decks, unknown card references, and mode specs resolving the saved deck.
- Editor API tests will cover load/save/delete against isolated temporary data, expected-hash conflict protection, deterministic response statuses, and the absence of writes to a parallel editor-only data directory.
- Existing pure card-draft and deck-draft tests will be extended to prove conversion into the canonical definitions, preservation of art metadata, validation errors, and legacy/migration behavior where compatibility is intentionally supported.
- Art-catalog tests will cover family/tier parsing, stable sorting, duplicate and `copy` filtering, exclusion of hover-only and arbitrary files, explicit handling of card backs/special assets, missing directories, and malformed names.
- Asset-serving tests will cover successful canonical files and MIME types, not-found behavior, traversal and absolute-path rejection, unsupported extensions, duplicate resolution, and parity between development and production URL contracts.
- Client component tests will render a card with a valid selected asset, no art metadata, an unavailable asset, a card-back fallback, and hover/emblem variants. Assertions will use accessible labels, visible behavior, and resolved URLs rather than private component implementation.
- A repository-level integration test will exercise the editor/runtime round trip: save a valid card and deck, load the validated catalog, resolve the deck through a runtime mode specification, and verify the client-facing art reference.
- Build tests will verify that root and editor type checks, unit/component tests, content validation, asset checks, and production builds all pass from a clean checkout. They will verify that editor-only dependencies do not enter rules/server bundles.
- Prior art to follow includes the existing editor API tests using temporary directories, editor component tests using Testing Library and mocked fetch, art scanning/serving tests, and root content-catalog tests using Node's test runner and strict assertions.

## Out of Scope

- Redesigning the card editor's visual language or adding unrelated editor features.
- Implementing player-facing deckbuilding, deck ownership, accounts, remote CMS behavior, cloud asset storage, matchmaking, or persistent player data.
- Rebalancing cards, effects, modes, combat rules, enemy behavior, or authoritative simulation.
- Creating or commissioning new artwork, replacing the existing art catalog, or doing broad image processing unrelated to the identifier/serving contract.
- Adding arbitrary runtime filesystem access to the rules layer or moving authoritative simulation into the browser.
- Broad client presentation work unrelated to rendering cards, card art, fallbacks, and the minimum integration needed to exercise those views.
- Supporting every legacy editor field or art filename if it conflicts with the authoritative content contract; unsupported content must instead produce an actionable migration/validation error.
- Maintaining two independently writable card/deck data stores after the migration is complete.

## Further Notes

- This spec treats the epic's existing implementation seams as the expected starting points: editor persistence and art scanning, pure card/deck draft conversion, conflict-aware editor saves, the validated content catalog, the injected rules catalog, the server's authoritative boundary, and the presentation-only client.
- No relevant `docs/adr/` directory is present in the current checkout. The architecture guidance in `ARCHITECTURE.md` is therefore treated as the governing design reference: content loads and validates at startup, rules stay pure and deterministic, and clients render authoritative server views.
- The requested seam check is resolved without an interview: use the single canonical content-and-asset integration seam described in Testing Decisions, with focused tests at existing editor API, catalog, art-serving, and client component boundaries only where their behavior cannot be covered through that seam.
- The epic mentions both existing `src/content/`/`src/art/` locations and older editor conventions such as `data/cards` and `/art/base_cards/cut/`. The implementation must first inventory the checked-in layout, then choose and document one canonical layout and any explicit compatibility alias; it must not infer that both are permanent sources of truth.
- The editor's current useful behavior—card/deck drafts, validation, art-family discovery, previews, optimistic-save protection, and deletion—should be preserved while changing its integration boundary.
- The completed issue should be considered ready for implementation only when its acceptance evidence demonstrates a clean-checkout workflow, not merely isolated editor success or a development-only asset preview.
