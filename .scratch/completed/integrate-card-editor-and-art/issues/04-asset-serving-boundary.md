# 04: Asset-serving boundary — path-safe URLs, dev/prod parity, fallbacks

**What to build:** An explicit URL boundary constrained to the canonical art root. Traversal attempts, absolute-path tricks, unknown files, and unsupported extensions get defined not-found behavior and never expose arbitrary repository files. Duplicate resolution is deterministic; missing or invalid art metadata has a stable, deterministic fallback (defined fallback treatment or card back) rather than a broken image. Development middleware and the production/static build implement the same public asset URL contract, and the build packages every canonical asset referenced by valid content or fails validation when one cannot be packaged — never depending on ignored local files.

Demoable end to end: a saved card's art previews identically in the development workflow and a production build, and missing art degrades to the defined fallback in both.

**Blocked by:** 03 (art-family identifier contract — deterministic discovery).

**Status:** done

- [x] Asset lookup is path-safe and constrained to the canonical art root; traversal and absolute-path requests are rejected
- [x] Unknown files and unsupported extensions return defined not-found behavior with correct status/MIME handling
- [x] Duplicate art artifacts resolve deterministically; adding a `copy` file cannot change which art an identifier resolves to
- [x] Missing/unavailable art has a stable presentation-only fallback, not a broken image URL
- [x] Development and production implement the same public asset URL contract; the build packages referenced assets or fails validation
- [x] Asset-serving tests cover successful files/MIME types, not-found behavior, traversal rejection, unsupported extensions, duplicate resolution, and dev/prod parity

## Answer

Implemented as ADR 0003. The pure path-safety decision lives in the shared
contract module — `artUrlToFilename(url)` in `src/content/art.ts` — which maps
public `/art/base_cards/cut/…` URLs (or the mount-stripped dev form) onto
canonical filenames and returns null for traversal, encoded tricks, unknown
files, `copy` artifacts, and unsupported extensions. `src/server/art-serving.ts`
adds the node layer: `serveArtFile` reads only contract-named files directly
under `src/art/` (200 `image/png`, else a defined 404 — no directory scan, so
`copy` files can never change what an identifier resolves to), and
`referencedArtFilenames` + `validateArtPackaging` derive and validate the
packaging set from the card catalog plus the always-referenced card-back
fallback.

The card editor's dev middleware and production build both consume that shared
module (`src/card-editor/src/lib/art-serving.ts` bridges it into the editor
root): dev serves through `serveArtFile`, and a `generateBundle` plugin
validates every referenced asset exists — failing the build with the missing
list otherwise — and emits them at the same public URLs. Missing art falls
back to the card back through the ADR 0002 URL builders, which is therefore
always packaged. Covered by `test/art-serving.test.ts` (12 tests); the old
permissive `readArtFile` helper was removed along with its editor-local tests.
Documented in `docs/adr/0003-asset-serving-boundary.md`, `CONTEXT.md`, and
`ARCHITECTURE.md`.
