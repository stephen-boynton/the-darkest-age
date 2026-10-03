# ADR 0012: The CMS runs balance as a child process of the balance CLI

Status: Accepted

## Context

The CMS gains a Balance Lab screen that builds a matchup, runs it and shows the report. Balance runs already exist as the CLI `src/cli/balance.ts`, which splits seeds across worker threads (`runBalanceInWorkers`) and writes a JSON report plus a Markdown summary to `balance-reports/`. The CMS server is Vite middleware in `src/cms/vite.config.ts`, so the obvious move is to import the runner there.

## Decision

The CMS spawns `tsx src/cli/balance.ts --stdin --json-progress --name <slug>-<timestamp>` from the repo root, one run at a time, and polls its state (`src/cms/src/lib/balance-store.ts`). The CLI reads the request from stdin and writes NDJSON progress, then a `done` or `error` line. Cancelling kills the child.

- **Fresh content every run.** `src/content/catalog.ts` loads content through JSON module imports, which an in-process import would cache for the dev server's lifetime. A new process always plays the content saved on disk, so a card edited and saved in the CMS shows up in the next run. Unsaved editor drafts are never included, and the screen says so.
- **The worker URL keeps working.** `balance-runner.ts` finds its worker with `new URL('./balance-worker.ts', import.meta.url)`, which breaks once Vite bundles the config.
- **The dev server stays responsive.** A long planner run uses every core in another process, and cancelling is just `child.kill()`. The CLI writes the report only at the end, so a cancelled run leaves no file.
- **CLI and GUI runs match.** Both go through the same code path and output directory, so a GUI run's JSON is byte-identical to the CLI's for the same request, and the history lists reports from both.

## Consequences

- Progress comes from the runner splitting seeds into more chunks than workers (`workers × 8`) for a pool of long-lived workers to play. Reports still merge exactly, so the pooled report deep-equals a single-threaded run.
- The CMS imports from Sim only what is pure and cheap: the presets, the report types, `gamesInRequest`, and the Markdown summary with its number formatters, so the results screen reads exactly as the `.md` report. It never calls `runBalance` itself.
- Run state lives in the dev server's memory: restarting the CMS forgets runs in flight (and kills their process). Finished runs survive as files.

## Considered Options

- **Import `runBalanceInWorkers` into `vite.config.ts`:** no process spawn, but it plays stale content and breaks the worker URL once bundled. Rejected.
- **Server-sent events for progress:** pushes progress instead of polling every 500 ms. Polling is simpler and fine for a local tool. Rejected.
