# ADR 0004: Integrated check workflow and clean-checkout reproducibility

Date: 2026-09-29
Status: Accepted

## Context

The repository now contains two TypeScript projects with separate toolchains:

- the **game root** (rules, content, session, net, server, client) — Node test runner through `tsx`, ESLint, `tsc --noEmit`, Vite client build;
- the **card editor** (`src/card-editor/`, Svelte + Vite + Vitest, npm-managed with its own lockfile).

Contributors and CI need one supported command that proves a clean checkout is healthy: type checks, unit/component tests, content validation, asset checks, and production builds for both projects. Nothing here should depend on local, untracked data — a fresh clone must run the documented workflow unchanged.

## Decision

1. **One supported command.** From the repository root, `pnpm verify` (or `npm run verify`) runs the full validated workflow, in order:

   1. Root type check (`tsc --noEmit`)
   2. Root lint (ESLint)
   3. Root tests (Node test runner through `tsx`) — includes content validation and asset checks
   4. Root production client build (`vite build`)
   5. Editor type check (`svelte-check` + `tsc`)
   6. Editor tests (Vitest)
   7. Editor production build (`vite build`)

   Individual steps remain available (`pnpm build`, `pnpm test`, `pnpm lint`, `pnpm build:client`, and the editor's `npm run dev|check|test|build`), but `verify` is the single command referenced by documentation and CI.

2. **Clean checkout, no ignored local data.** At the game root the only ignored paths are build artifacts and dependency directories (`node_modules/`, `dist/`, `.vite/`, `coverage/`); the editor's own `.gitignore` adds only local-environment exclusions (logs, `*.local`, editor/OS files such as `.idea`, `.vscode`, `.DS_Store`). All content (`src/content/data/`), all art (`src/art/`), and all source are tracked, so `git clone && pnpm install && npm install in src/card-editor && pnpm verify` is fully reproducible.

3. **Bundle boundary.** Editor-only dependencies — Svelte, the editor's Vite toolchain, browser APIs, and the filesystem-facing editor stores — must not enter rules or server bundles. Because both production bundles are built only from tracked sources under `src/`, excluding those dependencies at source level excludes them from every emitted bundle. This is pinned by `test/integration-round-trip.test.ts`, which scans `src/rules`, `src/content`, `src/session`, `src/net`, and `src/server` for forbidden imports and browser globals, and forbids `node:` builtins in `src/rules` (the pure engine).

4. **Repository-level integration test.** `test/integration-round-trip.test.ts` proves the full round trip against repository seams: a card and deck saved through the editor's canonical stores load through the validated content catalog, resolve through a runtime mode specification via `createBattleSession`, play through the rules engine via `resolve()`, and the client-facing art reference resolves through the shared `src/content/art.ts` contract to a real file under canonical `src/art/`, with the card-back fallback for unusable metadata.

## Migration and compatibility

- The canonical content layout (ADR 0001) is the only supported source of truth: `src/content/data/cards.json`, `src/content/data/decks.json`, and `src/art/`. The legacy `data/` directory has been removed; `art/base_cards/cut/` survives only as the read-only public URL prefix (ADR 0002).
- Older editor conventions (`data/cards`, `/art/base_cards/cut/` filenames on disk) require no migration step in this workflow: the editor writes the canonical layout directly, and the URL alias is resolved by the shared contract, not by a data copy.
- The integrated command is additive: no previous command changed meaning; `pnpm build` and the editor scripts keep their individual behaviour.

## Fallbacks

- Content: a card that fails canonical validation is rejected with an actionable error at save time; the game catalog never loads invalid content.
- Art: missing, malformed, or path-unsafe art metadata degrades to the card-back fallback at the client seam (ADR 0003); the editor and serving boundary return defined not-found responses rather than guessing a file.
- Checks: `pnpm verify` fails fast at the first red step, so a failing step names the layer that broke.

## Extension points

- New validation or asset checks belong as Node tests under `test/` (they run inside step 3 of `verify` automatically).
- New projects or toolchains join the single command by extending the `verify` script chain in order — one command remains the contract for CI and contributors.
- The bundle-boundary scan in `test/integration-round-trip.test.ts` is the designated interim guard until an explicit import-direction lint rule lands (see ARCHITECTURE.md, Import Direction); new restricted layers are added to its layer list.

## Consequences

- CI and contributors have exactly one green/red signal for repository health.
- The editor stays a leaf project: nothing in the game imports from `src/card-editor/` except tests that exercise its canonical store seams (the documented data boundary).
- Test runs that need the editor stores require the editor sources only (they are plain TypeScript; no editor `npm install` is needed for root tests).
- Production builds for both projects run in every verification, so asset-serving packaging (ADR 0003) and editor-only dependency exclusion are continuously checked.
