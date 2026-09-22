# ADR 0003: Asset-serving boundary

Date: 2026-09-27
Status: Accepted

## Context

Ticket 03 (ADR 0002) gave the editor, the serving boundary, and the client one
art-family identifier contract, but serving itself was still ad-hoc: the card
editor's dev middleware read any file under the art roots with any extension,
mapped URLs onto `src/art/` by string surgery, and the production build served
no art at all — dev and prod would disagree on what a public art URL resolves
to. Traversal attempts, `copy` artifacts, and unknown files needed defined
not-found behaviour, and missing art needed a stable fallback.

## Decision

1. **One pure URL contract.** `src/content/art.ts` owns the whole path-safety
   decision: `artUrlToFilename(url)` accepts only the public
   `/art/base_cards/cut/` prefix (or the mount-stripped dev form) plus a
   single canonical art filename, and returns null — never a guess — for
   traversal, encoded segments, subdirectories, unsupported extensions,
   unknown files, `copy` artifacts, and non-canonical names.
2. **One node serving implementation.** `src/server/art-serving.ts`
   (`serveArtFile`) reads only files named by `artUrlToFilename`, directly
   under the canonical art root `src/art/`. Everything else is a defined 404;
   successful responses are `200 image/png`. Because resolution never scans
   the directory, adding a `copy` file cannot change what an identifier
   resolves to.
3. **Dev/prod parity.** The card editor's dev middleware and its production
   build plugin both go through `src/server/art-serving.ts` (bridged into the
   editor via `src/card-editor/src/lib/art-serving.ts`). The build validates
   that every canonical asset referenced by valid content — plus the
   card-back fallback asset — exists and packages them at the same public
   URLs the dev middleware serves; a missing referenced asset fails the build.
4. **Fallback is presentation-level.** URL builders (`variantUrl`,
   `cardBackUrl`) already fall back to the card back for missing/invalid art
   metadata (ADR 0002); the card-back asset is therefore always packaged, so
   the fallback never becomes a broken image URL in dev or prod.

## Consequences

- A saved card's art previews identically in the dev workflow and a
  production build, and missing art degrades to the card back in both.
- The boundary is the single integration point the game server and client
  (ticket 05) consume; they must not re-implement filename or URL logic.
- Tests: `test/art-serving.test.ts` covers successful files and MIME,
  not-found behaviour, traversal rejection, unsupported extensions,
  duplicate resolution, and the dev/prod URL contract.
