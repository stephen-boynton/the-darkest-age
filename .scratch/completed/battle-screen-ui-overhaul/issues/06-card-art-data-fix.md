Type: task
Status: resolved

## Question

None of the 7 cards in `src/content/data/cards.json` (`attack`, `defend`, `ward`, `ember`, `mend`, `fire_strike`, `second_wind`) have `art_family`/`art_tier` set, so every card currently falls back to the card-back image via `resolveCardArt`'s defined degradation — this is the concrete cause of "images not loading." ~60 art files exist under `src/art/` (e.g. `Attack_Card_1_emblem_text_panel.png`, `Cloud_Card_9_emblem_text_panel.png`, etc.) with no card currently referencing any of them.

The task: assign each of the 7 cards an existing `{art_family}_{tier}` pair from `src/art/` (verified against `discoverArtCatalog`/`referencedArtFilenames` so the assignment is one the asset-serving boundary and build packaging already recognize as valid), and confirm `pnpm test`'s asset-validation coverage passes with real art wired up instead of universal fallback.

This ticket has no dependency on the canvas rewrite (tickets 01–05) — it's a `cards.json` data change, independent of however the screen ends up rendering, and can be picked up any time.

## Answer

Wired all 7 shipped cards to real art, by colour/effect theme:

- `attack` → `Attack_Card_1`
- `defend` → `Defense_Card_1`
- `ward` → `Defense_Card_2`
- `ember` → `Fire_Card_1`
- `mend` → `Heal_Card_1`
- `fire_strike` → `Fire_Card_2`
- `second_wind` → `Heal_Card_2`

`art_family`/`art_tier` were data-only in `cards.json` before this; they weren't yet a validated part of the schema, so they'd have been silently stripped on load. Fixing the reported bug required a schema change, not just data:

- Added `art_family?: string; art_tier?: number` to `CardDefinition` (`src/rules/types.ts`).
- Added the same to `RawCard` and passed them through in `validateCard` (`src/content/catalog.ts`), permissively (bad/missing values are the card-art seam's existing "fall back to card back" case, not a thrown error — no new strict validation added).
- No client changes needed: `battle-screen.ts` already passes the whole `CardDefinition` as `art` into `createCardElement` → `resolveCardArt`, so real art flows through existing plumbing once the catalog carries it.

Added the missing "asset-validation coverage" the ticket asked to confirm — it didn't exist before (`referencedArtFilenames`/`validateArtPackaging` were only exercised against synthetic fixtures, never the real shipped `cards.json` against the real `src/art/`). New test in `test/content.test.ts`: every shipped card has `art_family`/`art_tier`, and `referencedArtFilenames(catalog.cards)` packages cleanly against `src/art/` via `validateArtPackaging`.

Updated `test/battle-screen.test.ts`'s "hand cards keep the existing art-serving boundary with fallback behavior" test, which was asserting the exact bug this ticket fixes (asserted `dataset.art === 'fallback'` for a card with no authored art). Renamed and re-pointed it at `'authored'`, keeping its runtime-failure-degrades-to-fallback assertion.

Verified: `pnpm test` (396/396), `pnpm run build` (tsc --noEmit), `pnpm run lint` (eslint), and the card editor's own `npm run check` + `npm run test` (152/152) — all clean.
