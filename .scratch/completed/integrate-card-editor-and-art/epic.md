# Integrate Card Editor and Art Assets

**Status:** `draft`

**Goal:** Make the existing card editor and `src/art/` catalog first-class parts of the game repository so card content can be authored, validated, served, and rendered by the game without duplicate or incompatible data pipelines.

## Problem / Opportunity

The repository currently contains a substantial standalone Svelte card editor under `src/cms/` and a large collection of card art under `src/art/`, while the game architecture expects shared card content under `src/content/` and presentation under `src/client/`. The editor already supports card and deck drafts, validation, persistence, art-family discovery, previews, and optimistic-save protection, but its API, data paths, build boundary, and art URLs are not yet integrated with the game runtime.

Completing this milestone creates one dependable content path: authored card definitions and decks are stored in the format consumed by the authoritative rules engine, art assets are available through a deliberate serving/build contract, and the client can render card art using the same identifiers the editor uses.

## Scope

- Establish a shared card/deck content contract between the editor, `src/content/`, rules, server, and client.
- Integrate editor persistence with the repository's canonical content data rather than an isolated or conflicting data directory.
- Define and implement the art asset pipeline: canonical filenames, family/tier identifiers, duplicate handling, URL generation, static serving, and build/development behavior.
- Make the editor runnable through the repository's supported development/build workflow, with a deliberate route or entry-point boundary from the game application.
- Expose validated card and deck catalogs to the game server and rules engine without introducing filesystem access into the pure rules layer.
- Provide client-side card presentation that can resolve card art from card definitions and render appropriate emblem, hover, and fallback/back assets.
- Preserve the editor's card/deck authoring workflows, validation, diff/conflict protection, deletion behavior, and testability while adapting their integration seams.
- Add integration and regression coverage for content loading, asset serving, editor-to-runtime round trips, missing/invalid art, and production build output.
- Document the resulting ownership and import/build boundaries so future content work does not recreate a second source of truth.

## Out of Scope

- Redesigning the card editor's visual language or adding unrelated editor features.
- Implementing deckbuilding as a player-facing gameplay feature; the editor is a content-authoring tool unless a later epic explicitly changes that boundary.
- Rebalancing cards, effects, modes, combat rules, or enemy behavior.
- Creating an account system, remote CMS, cloud asset storage, matchmaking, or persistent player data.
- Replacing the existing art catalog with newly commissioned artwork.
- Adding arbitrary runtime filesystem access to `src/rules/` or moving authoritative simulation into the browser.
- Broad client presentation work unrelated to card rendering and art integration.

## Success Criteria

- [ ] A card authored or edited in the card editor can be saved into the canonical content representation and is loadable by the game content catalog without a manual copy or format conversion step.
- [ ] A deck authored in the editor can be validated against the canonical card catalog and consumed by the server/rules setup using the same card IDs.
- [ ] The editor and game client resolve the same art-family/tier identifiers to the same assets in development and production builds.
- [ ] Canonical art assets are served through an explicit, path-safe interface; duplicate/copy artifacts and missing assets have deterministic behavior.
- [ ] The game client can render a card with its selected art, including a defined fallback when art metadata is absent or unavailable.
- [ ] The repository has one documented source of truth for card/deck data and one documented ownership boundary for editor-only versus runtime code.
- [ ] Root-level checks and cms checks both pass, including unit, component, content-validation, asset-serving, and build/integration coverage.
- [ ] A clean checkout can start the supported development workflow and exercise the editor, content API/catalog, and client asset paths without relying on ignored local files.

## Sub-features / Phases

The coherent pieces of work that will each need their own spec. List in roughly the order they would be implemented.

| #   | Name                                               | Description                                                                                                                                                             | Size   |
| --- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | Content contract and source-of-truth alignment     | Reconcile the editor's `CardDefinition`/`DeckDefinition` shapes and persistence paths with `src/content/data`, catalog validation, and the rules import boundary.       | large  |
| 2   | Art catalog and asset pipeline                     | Normalize the flat `src/art/` catalog into a documented family/tier asset contract with safe serving, duplicate filtering, fallback behavior, and production packaging. | medium |
| 3   | Editor runtime and build integration               | Integrate the standalone Svelte editor's dev server/API/build lifecycle with the repository workflow while keeping editor-only dependencies out of the rules runtime.   | large  |
| 4   | Runtime card-art presentation                      | Add the client-facing card rendering seam that consumes canonical card metadata and resolves the integrated art assets for hand, deck, or card-detail views.            | medium |
| 5   | Cross-boundary validation and synchronization      | Add checks that catch stale, malformed, duplicate, missing, or incompatible card/deck/art content before it reaches a running game.                                     | medium |
| 6   | End-to-end integration hardening and documentation | Verify clean-checkout development and production flows, remove duplicate assumptions, and document ownership, commands, URLs, and extension points.                     | medium |

## Dependencies

This epic depends on the existing card editor implementation, the current `src/art/` assets, the `src/content/` catalog/rules contracts, and the server/client seams described in `ARCHITECTURE.md`. The content contract should be settled before wiring runtime consumers; the art URL/packaging contract should be settled before client rendering is finalized.

Completing this epic unlocks reliable content authoring for future cards and decks, card-rich client presentation, and later tooling such as bulk content validation, richer card previews, and player-facing deck features without introducing another data source.

## Risks and Assumptions

- The editor currently appears to use paths such as `data/cards` and `/art/base_cards/cut/...`, while the repository contains canonical runtime content under `src/content/` and art directly under `src/art/`; the exact migration/alias strategy must be specified rather than silently maintaining both.
- Existing card JSON may contain fields or effect variants that are accepted by the editor but not by the current runtime validator. Integration must preserve authoritative validation and report incompatibilities clearly.
- The large art directory contains duplicate `copy` artifacts and special files such as card backs; treating every PNG as a valid family/tier asset would produce unstable editor and client behavior.
- The editor is a Svelte/Vite application with its own dependency and test boundary, while the root game is a TypeScript server/client project. Build orchestration must avoid coupling browser-only code into server or rules bundles.
- Static asset URLs and production deployment assumptions are not yet fully defined; development success alone is insufficient evidence that packaged builds work.
- Renaming or moving canonical content could break existing tests, imports, or external workflows. Prefer an explicit migration with compatibility tests over an implicit path change.

## Further Notes

The current editor already provides useful seams to preserve: `src/cms/src/lib/api.ts` for testable persistence and art scanning, `card-draft.ts`/`deck-draft.ts` for pure conversions and validation, `art.ts` for URL resolution, and `EditorSession` for conflict-aware saves. The integration should deepen those seams rather than copy their logic into the game runtime.

The game architecture states that content is loaded and validated once at startup, rules remain pure and deterministic, and the browser receives authoritative views from the server. The integrated design should respect those directions: the editor may write content, the server/catalog may load and validate it, the rules engine should receive an injected catalog, and the client should only use card metadata/art for presentation.
