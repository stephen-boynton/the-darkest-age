# Card Editor

A local web app for browsing and editing the card data of The Darkest Age. Built with Svelte 5 + TypeScript + Vite, styled with Tailwind v4.

## Launch

One command, from this directory:

```sh
npm run dev
```

This starts the dev server and auto-opens the browser. It serves the canonical content catalog — `src/content/data/cards.json` and `src/content/data/decks.json` (`{ deckId: cardId[] }`; card and deck saves write straight into them, no conversion step) — and card art from `src/art/` (served under the legacy `/art/base_cards/cut/…` URL prefix).

## Scripts

This tool is verified as part of the repository's single supported command, `pnpm verify` from the repository root (ADR 0004 in `docs/adr/`), which runs the editor's check, test, and build steps together with the game's.

| Script               | Purpose                                                |
| -------------------- | ------------------------------------------------------ |
| `npm run dev`        | Start the dev server with HMR (auto-opens the browser) |
| `npm run check`      | Run `svelte-check` + `tsc` typechecking                |
| `npm run build`      | Production build to `dist/`                            |
| `npm run test`       | Run vitest once (CI-style)                             |
| `npm run test:watch` | Run vitest in watch mode                               |

## Testing seam

Vitest is configured in `vitest.config.ts`, picking up `src/**/*.test.ts`. `src/smoke.test.ts` is a trivially passing test proving the seam works — later tickets can add real tests there or alongside the code they cover.

## Layout

- `src/App.svelte` — entry component (card grid + deck builder flows)
- `src/lib/` — feature code
  - `canonical-card.ts` — the canonical card contract (types + validation, pure)
  - `canonical-store.ts` — node-side load/save/delete against the canonical cards.json
  - `canonical-deck-store.ts` — node-side load/save/delete against the canonical decks.json
  - `card-draft.ts` — draft ⇄ canonical card conversion and validation
  - `deck-draft.ts` — deck builder draft model (canonical decks store only the id → card id list; display name/type/description are editor draft state)
- `vite.config.ts` — includes dev middleware serving card/deck data and art from the repo root
