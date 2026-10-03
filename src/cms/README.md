# Card Editor

A local web app for browsing and editing the card data of The Darkest Age. Built with Svelte 5 + TypeScript + Vite, styled with Tailwind v4.

## Launch

One command, from this directory:

```sh
npm run dev
```

This starts the dev server and auto-opens the browser. It serves the canonical content catalog — `src/content/data/cards.json` and `src/content/data/decks.json` (`{ deckId: cardId[] }`; card and deck saves write straight into them, no conversion step) — and card art from `src/art/` (served under the legacy `/art/base_cards/cut/…` URL prefix).

## Balance Lab

The **Balance** button opens a GUI for `npm run balance`. Pick two teams of AI seats (class, deck, AI profile each), or load one of the shipped presets, set the seed count (each seed plays twice, seats swapped), and Run. Optional: run under both AI profiles (the same seats once on `rules`, once on `planner`, shown side by side), and under Advanced the seed start, turn cap and combo scope.

Each run is a child process of the balance CLI (ADR 0012), so it plays the content **saved** on disk; unsaved editor changes are not included. Reports go to `balance-reports/<name>-<timestamp>.json` and `.md`, as a CLI run's do. The history sidebar lists every report there, CLI-made ones included; **Re-run** loads a report's matchup back into the form. Results show each matchup's win split with 95% CIs against 50%, AI health, per-class and per-card tables, rolls, and the Markdown summary to copy.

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
  - `balance-draft.ts` — Balance Lab form model ⇄ `BalanceRequest`, and its validation
  - `balance-store.ts` — node-side balance report listing/reading and the balance run child process
  - `deck-draft.ts` — deck builder draft model (canonical decks store only the id → card id list; display name/type/description are editor draft state)
- `vite.config.ts` — includes dev middleware serving card/deck data and art from the repo root
