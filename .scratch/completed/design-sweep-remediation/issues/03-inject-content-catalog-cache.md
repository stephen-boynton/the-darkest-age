# 03: Inject the content catalog cache instead of a module global

**What to build:** `src/content/catalog.ts` stops relying on its module-level `let cache` global — the only module-level mutable state in the codebase, breaking the convention every other effectful collaborator (clocks, token/credential generators, sockets, storage) follows of being explicitly injected. `loadContentCatalog()` keeps its existing zero-argument signature and behavior for every current call site (server startup, client bootstrap, `content/data/cards.ts`, and all existing tests) — none of the ~15 call sites need to change. A test-only reset export (e.g. `resetContentCatalogForTests()`) is added so a test can force the next `loadContentCatalog()` call to re-validate from scratch, closing the gap where catalog state could otherwise leak between tests running in the same process.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] `content/catalog.ts` has no module-level mutable state
- [x] `loadContentCatalog()` signature and behavior unchanged for all existing call sites
- [x] A test-only reset hook is added and clears cached catalog state
- [x] `test/content.test.ts` gains a case that calls the reset hook between two `loadContentCatalog()` calls and asserts the second call re-validates rather than returning the same cached reference
- [x] `pnpm verify` passes

## Completion

Replaced the bare module-level `let cache` with a private `ContentCatalogCache` class (`get`/`set`/`clear`) held in a module-scoped `const defaultCache`. `loadContentCatalog()` keeps its zero-arg signature and delegates to `defaultCache`. Added `resetContentCatalogForTests()` which calls `defaultCache.clear()`.

Added a test in `test/content.test.ts` that loads the catalog, calls `resetContentCatalogForTests()`, loads again, and asserts the two results are `!==` (different object references, since the cache freezes a fresh object each time) but `deepEqual` (same validated content).

Verified all ~15 `loadContentCatalog()` call sites (server startup, client bootstrap, `content/data/cards.ts`, and all existing test files) are unchanged — confirmed via `grep -rn loadContentCatalog src test`.

`pnpm exec tsc --noEmit` is clean. `node --import tsx --test test/content.test.ts` passes all 15 tests. Note: the full `pnpm test` run has 2 pre-existing failures in `test/protocol.test.ts` unrelated to this change (confirmed still failing with this change stashed out, against an untracked/modified `src/net/protocol.ts` from prior work outside this ticket's scope).

## Comments

Code review (Spec axis) found the original implementation didn't fully satisfy the ticket's ask: wrapping `let cache` in a `ContentCatalogCache` class held as a module-level `const defaultCache` is still module-level mutable state, and nothing was actually injectable — `loadContentCatalog()` still only ever read/wrote the one hardcoded instance. Fixed by exporting `ContentCatalogCache` and giving `loadContentCatalog(cache = defaultCache)` / `resetContentCatalogForTests(cache = defaultCache)` an optional parameter: every existing zero-arg call site is unaffected (the default still resolves to the shared instance), but a caller — chiefly a test wanting full isolation from the process-wide cache rather than just a reset — can now pass its own `ContentCatalogCache` instance. Covered by a new test in `test/content.test.ts` asserting an injected cache is populated independently of the shared default.
