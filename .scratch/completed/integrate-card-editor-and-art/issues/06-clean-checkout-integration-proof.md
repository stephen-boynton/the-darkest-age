# 06: Clean-checkout integration proof — workflow commands, docs, and the end-to-end test

**What to build:** One supported repository command runs root checks and card-editor checks together as a single validated workflow. A clean checkout starts the documented development workflow with no ignored local data, so repository setup is reproducible for contributors and CI. A repository-level integration test proves the full round trip: save a valid card and deck in the editor, load the validated catalog, resolve the deck through a runtime mode specification, and verify the client-facing art reference. Documentation records the source of truth, ownership boundaries between editor-only code, content, rules, server, and client, the public asset URL contract, supported commands, migration/compatibility behavior, fallback behavior, and extension points.

Demoable end to end: a fresh clone runs the documented workflow and the full root/editor check suite — type checks, unit/component tests, content validation, asset checks, and production builds — passes green, with editor-only dependencies excluded from rules/server bundles.

**Blocked by:** 05 (client card-art presentation seam).

**Status:** resolved

- [x] A single supported command runs root and card-editor checks together
- [x] A clean checkout starts the documented development workflow without ignored local data
- [x] The repository-level integration test proves the editor/runtime/client round trip
- [x] Root and editor type checks, tests, content validation, asset checks, and production builds pass from a clean checkout
- [x] Editor-only dependencies (browser APIs, filesystem, Svelte) do not enter rules or server bundles
- [x] Documentation covers source of truth, ownership boundaries, asset URL contract, supported commands, migration/compatibility, fallbacks, and extension points

## Answer

- `pnpm verify` (root `package.json`) runs the whole validated workflow in order: root `tsc --noEmit`, ESLint, Node-test suite (includes content validation and asset checks), production client build, then the editor's `npm run check`, `npm run test`, and `npm run build` (ADR 0004).
- Clean checkout: the only ignored paths are `node_modules/`, `dist/`, `.vite/`, `coverage/` (build artifacts/deps); all content and art are tracked, and `git ls-files -i -c` confirms no tracked-ignored data. `pnpm install` + `npm install` in `src/card-editor` + `pnpm verify` is the documented reproducible workflow.
- `test/integration-round-trip.test.ts` proves the full round trip: editor `saveCanonicalCard`/`saveCanonicalDeck` → `validateContent` → `createBattle('pve', seed, catalog)` resolves the editor-saved deck through the runtime mode spec → `resolve()` plays the editor-saved card; the client-facing art reference (`resolveCardArt`) maps through the shared contract (`artUrlToFilename`) to a real file under canonical `src/art/`, and unusable metadata degrades to the card back.
- The same file pins the bundle boundary: source scans of `src/rules`, `src/content`, `src/session`, `src/net`, and `src/server` reject Svelte/Vite/card-editor/client imports, browser globals, and (for rules) `node:` builtins.
- Docs: ADR 0004 records the command, clean-checkout guarantees, bundle boundary, and integration test; ARCHITECTURE.md gained the updated supported-commands list, the integration test in the testing map, and the editor exclusion in Import Direction; CONTEXT.md links ADR 0004.
