# Card Editor

A local web app for browsing and editing the card data of The Darkest Age. Built with Svelte 5 + TypeScript + Vite, styled with Tailwind v4.

## Launch

One command, from this directory:

```sh
npm run dev
```

This starts the dev server and auto-opens the browser. It serves the canonical card catalog (`src/content/data/cards.json` — saves write straight into it, no conversion step), the legacy per-file deck store (`data/decks`, ticket 02 migrates decks), and card art from `src/art/` (served under the legacy `/art/base_cards/cut/…` URL prefix).

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Start the dev server with HMR (auto-opens the browser) |
| `npm run check` | Run `svelte-check` + `tsc` typechecking |
| `npm run build` | Production build to `dist/` |
| `npm run test` | Run vitest once (CI-style) |
| `npm run test:watch` | Run vitest in watch mode |

## Testing seam

Vitest is configured in `vitest.config.ts`, picking up `src/**/*.test.ts`. `src/smoke.test.ts` is a trivially passing test proving the seam works — later tickets can add real tests there or alongside the code they cover.

## Layout

- `src/App.svelte` — entry component (currently a smoke test proving real data + art load)
- `src/lib/` — feature code
  - `canonical-card.ts` — the canonical card contract (types + validation, pure)
  - `canonical-store.ts` — node-side load/save/delete against the canonical cards.json
  - `card-draft.ts` — draft ⇄ canonical card conversion and validation
- `vite.config.ts` — includes dev middleware serving card data and art from the repo root

This tool is independent of the Godot engine code: do not modify the CardGameSkeleton addon or anything under `data/` from here.
