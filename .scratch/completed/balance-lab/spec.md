# Balance Lab — GUI for headless balance runs in the CMS

## Context
Balance runs exist only as a CLI (`npm run balance -- <preset|request.json>` → `src/cli/balance.ts`), producing JSON + Markdown in `balance-reports/`. Building a custom matchup means hand-writing a `BalanceRequest` JSON file, and reading results means scanning Markdown tables. Goal: a "Balance" screen in the CMS (`src/cms`) to pick seats (class, deck, AI profile per seat, N per team), set games / turn cap / combo scope, run, and read results visually. Runs are saved to `balance-reports/` and reopenable from a history list.

Decisions made with user:
- Two teams, N seats each (covers 1v1, PvE, coop).
- One matchup per run, plus a "run under both AI profiles" toggle (duplicates seats as `(rules)` / `(planner)` matchups, like `underBothProfiles` in `src/sim/presets.ts`).
- Save each run to `balance-reports/` (JSON + MD, same as CLI); history sidebar lists all reports there, including CLI-made ones.
- "Load preset" dropdown fills form from `BALANCE_PRESETS`.

## Architecture

### Execution: child process, not in-process
The CMS server is Vite middleware in `src/cms/vite.config.ts`. Run balance in a **child process** (`tsx`), not by importing `runBalanceInWorkers` into the config:
- `src/content/catalog.ts` imports content as JSON modules → an in-process import caches content; a fresh process always sees the latest saved cards/decks/classes/settings.
- `balance-runner.ts` resolves its worker via `new URL('./balance-worker.ts', import.meta.url)`, which breaks once Vite bundles the config.
- Long runs (planner, 500 seeds) don't block the dev server, and cancel = `child.kill()`.

Note shown in UI: runs use **saved** content; unsaved editor drafts aren't included.

### 1. Progress support in the runner — `src/cli/balance-runner.ts`
- Add optional `onProgress?: (doneGames, totalGames) => void` to `runBalanceInWorkers`.
- To get progress, split seeds into more chunks than workers (e.g. `workers * 8`, reusing `splitSeeds`) and run them through a small worker pool; each chunk completion reports progress. Merge stays exact (`mergeBalanceReports` sorts by seed). Existing test `a run split across worker threads merges...` still guards equivalence.

### 2. Machine-facing CLI mode — `src/cli/balance.ts`
- Add `--json-progress` flag: emit NDJSON progress lines on stdout (`{"type":"progress","done":N,"total":M}`) and a final `{"type":"done","jsonPath","markdownPath"}`; errors → `{"type":"error","message"}` + exit 1.
- Add `--stdin`: read the request JSON from stdin (no temp files).
- Report file name: `--name <slug>` option (defaults to current behaviour). CMS passes `<slug>-<timestamp>` so runs don't overwrite each other.

### 3. Request builder (pure, testable) — `src/cms/src/lib/balance-draft.ts`
- `BalanceDraft` type: `{ name, teams: [Seat[], Seat[]], bothProfiles: boolean, seedsFrom, seedCount, turnCap, comboScope?: ComboScope }`, `Seat = { classId, deckId?: string, aiProfile }`.
- `draftToRequest(draft): BalanceRequest` — flattens teams into `BalanceSeat[]` with `team` index; if `bothProfiles`, emits two matchups (ignoring per-seat profile) via the same naming as `underBothProfiles`.
- `requestToDraft(request): BalanceDraft` — for "Load preset" and "re-run from history"; detects the both-profiles pair.
- `validateBalanceDraft(draft, { classIds, deckIds }): FieldError[]` — ≥1 seat per team, known class/deck ids, `seedCount ≥ 1`, `turnCap ≥ 1`, reuse `FieldError` from `src/cms/src/lib/types.ts`.
- "Number of games" UI field: show `games = seedCount × 2 × matchups` beside the seed-count input (each seed is played twice, seats swapped — explained inline).
- Import types from `src/sim/balance.ts` and `isAiProfileId` / ids from `src/rules/ai-profiles.ts`; presets from `src/sim/presets.ts` (CMS already imports from `../../content`, so cross-tree imports are established).

### 4. Server endpoints — `src/cms/src/lib/balance-store.ts` + wiring in `vite.config.ts`
Follow the existing pattern (logic in `src/lib/*.ts` taking a directory arg so tests use temp dirs; `vite.config.ts` only wires middleware with `emitJSON`/`readBody`).
- `GET /api/balance/presets` → `BALANCE_PRESETS`.
- `POST /api/balance/run` → body `BalanceRequest` + name; spawns `tsx src/cli/balance.ts --stdin --json-progress --name <slug>` with `cwd = REPO_ROOT`; returns `{ runId }`. Keep an in-memory `Map<runId, RunState>` (`status`, `done`, `total`, `reportName?`, `error?`). One run at a time (reject 409 if busy) — simple and avoids CPU contention since the runner already uses all cores.
- `GET /api/balance/run/:id` → current `RunState` (UI polls every ~500 ms; simpler than SSE and fine locally).
- `POST /api/balance/run/:id/cancel` → kill child.
- `GET /api/balance/reports` → list `balance-reports/*.json`: `{ name, mtime, matchupNames, games }` newest first.
- `GET /api/balance/reports/:name` → full `BalanceReport` JSON. Validate name with existing `isValidId` from `src/cms/src/lib/api.ts`.

### 5. UI — `src/cms/src/lib/components/`
Add a "Balance" nav button next to Settings in `src/cms/src/App.svelte` (same `active` flag pattern as `openSettings`; closes other editors). Keep App.svelte thin: one `BalanceLab.svelte` holding the page.

**`BalanceLab.svelte`** — three regions:
1. **History sidebar**: past reports (name, date, games). Click → show results. "Re-run" → `requestToDraft` into form.
2. **Run form (`BalanceForm.svelte`)**:
   - Preset dropdown → fills draft.
   - Two team columns ("Team 0", "Team 1"), each a list of seat rows: class select (from `/api/classes`), deck select (default = "class default (<deck name>)", plus all decks), AI profile select (`rules` / `planner`; hidden when "both profiles" is on), remove button; "+ Add seat".
   - Seeds: count (→ shows "= N games"), advanced disclosure: seed start, turn cap (default 60), combo scope.
   - Run button → progress bar with `done / total games`, cancel button.
3. **Results (`BalanceResults.svelte`)**, one card per matchup:
   - **Headline**: horizontal stacked bar — Team 0 wins | draws | Team 1 wins, with percentages; under it each team's win rate with 95% CI as a whisker on a 0–100% axis with a 50% reference line. A plain-language verdict line: "Team 0 favoured (62.1%, CI 59–65%)" vs "Within noise of 50%" when the CI spans 50%.
   - **Stat tiles**: games, mean rounds ± sd, first-mover win rate, AI health (rejections/stalls/turn-cap hits — highlighted amber if >0), waste per turn.
   - **Per-class table**: damage / block / poison / HP loss / trait per round (conditional columns as in `summary.ts` `classTable`).
   - **Per-card table**: sortable by play rate, mean round, played-win rate; inline bar for play rate; "correlational" caveat as tooltip/footnote.
   - **Rolls table** (only if any): hit rate vs stated with CI.
   - Toggle "Show Markdown" → existing `balanceSummaryMarkdown` output for copy-paste.
   - When the run has both profiles, show the two matchups side by side for direct comparison.
   - Charts: plain SVG/Tailwind (no chart lib needed); follow dataviz skill guidance during implementation.

Formatting helpers (`percent`, `range`) — extract from `src/sim/summary.ts` into exported functions and reuse in Svelte so text matches the Markdown report.

## Files
- Modify: `src/cli/balance-runner.ts` (pool + progress), `src/cli/balance.ts` (`--stdin`, `--json-progress`, `--name`), `src/sim/summary.ts` (export formatters), `src/cms/vite.config.ts` (endpoints), `src/cms/src/App.svelte` (nav + mount), `src/cms/README.md` (document Balance screen).
- New: `src/cms/src/lib/balance-draft.ts`, `src/cms/src/lib/balance-store.ts`, `src/cms/src/lib/components/BalanceLab.svelte`, `BalanceForm.svelte`, `BalanceResults.svelte`, plus tests.
- Consider ADR (`docs/adr/0012-...`) for "CMS runs balance via child process" — short, since it's a non-obvious choice.

## Tests (TDD, per repo skills)
- `test/balance-cli.test.ts`: progress callback reports monotonically up to total; pooled run still deep-equals single-threaded run.
- `src/cms/src/lib/balance-draft.test.ts`: draft ↔ request round-trip for every preset; both-profiles expansion; validation errors.
- `src/cms/src/lib/balance-store.test.ts`: report listing/reading against a temp dir; rejects bad names.
- `BalanceForm` component test (like `DeckBuilder.test.ts`): add/remove seat, preset load fills form, games count updates.

## Verification
1. `pnpm verify` from repo root (build, lint, root tests, CMS check/test/build).
2. `pnpm author` → open Balance screen: load `pvp-warden-mirror`, set 20 seeds, run → progress bar advances, results show ~50% with CI spanning 50% ("within noise"); report appears in history and as `balance-reports/<name>-<ts>.json/.md`.
3. Build a coop 2v3 matchup by hand, run with "both profiles" → two matchup cards side by side.
4. Edit a card in the CMS, save, re-run → results reflect the change (fresh process picks up content).
5. Start a long run, cancel → child killed, status "cancelled", no report written.
6. Compare a GUI run vs `npm run balance -- pvp-warden-mirror --seeds 20` → identical JSON (determinism).
