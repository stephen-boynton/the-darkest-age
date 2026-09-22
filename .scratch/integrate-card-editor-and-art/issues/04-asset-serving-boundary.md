# 04: Asset-serving boundary — path-safe URLs, dev/prod parity, fallbacks

**What to build:** An explicit URL boundary constrained to the canonical art root. Traversal attempts, absolute-path tricks, unknown files, and unsupported extensions get defined not-found behavior and never expose arbitrary repository files. Duplicate resolution is deterministic; missing or invalid art metadata has a stable, deterministic fallback (defined fallback treatment or card back) rather than a broken image. Development middleware and the production/static build implement the same public asset URL contract, and the build packages every canonical asset referenced by valid content or fails validation when one cannot be packaged — never depending on ignored local files.

Demoable end to end: a saved card's art previews identically in the development workflow and a production build, and missing art degrades to the defined fallback in both.

**Blocked by:** 03 (art-family identifier contract — deterministic discovery).

**Status:** ready-for-agent

- [ ] Asset lookup is path-safe and constrained to the canonical art root; traversal and absolute-path requests are rejected
- [ ] Unknown files and unsupported extensions return defined not-found behavior with correct status/MIME handling
- [ ] Duplicate art artifacts resolve deterministically; adding a `copy` file cannot change which art an identifier resolves to
- [ ] Missing/unavailable art has a stable presentation-only fallback, not a broken image URL
- [ ] Development and production implement the same public asset URL contract; the build packages referenced assets or fails validation
- [ ] Asset-serving tests cover successful files/MIME types, not-found behavior, traversal rejection, unsupported extensions, duplicate resolution, and dev/prod parity
