# 06: Clean-checkout integration proof — workflow commands, docs, and the end-to-end test

**What to build:** One supported repository command runs root checks and card-editor checks together as a single validated workflow. A clean checkout starts the documented development workflow with no ignored local data, so repository setup is reproducible for contributors and CI. A repository-level integration test proves the full round trip: save a valid card and deck in the editor, load the validated catalog, resolve the deck through a runtime mode specification, and verify the client-facing art reference. Documentation records the source of truth, ownership boundaries between editor-only code, content, rules, server, and client, the public asset URL contract, supported commands, migration/compatibility behavior, fallback behavior, and extension points.

Demoable end to end: a fresh clone runs the documented workflow and the full root/editor check suite — type checks, unit/component tests, content validation, asset checks, and production builds — passes green, with editor-only dependencies excluded from rules/server bundles.

**Blocked by:** 05 (client card-art presentation seam).

**Status:** ready-for-agent

- [ ] A single supported command runs root and card-editor checks together
- [ ] A clean checkout starts the documented development workflow without ignored local data
- [ ] The repository-level integration test proves the editor/runtime/client round trip
- [ ] Root and editor type checks, tests, content validation, asset checks, and production builds pass from a clean checkout
- [ ] Editor-only dependencies (browser APIs, filesystem, Svelte) do not enter rules or server bundles
- [ ] Documentation covers source of truth, ownership boundaries, asset URL contract, supported commands, migration/compatibility, fallbacks, and extension points
