# 09: Balance CLI and presets

**What to build:** A designer runs a balance run from the command line and measures a change in minutes.

- **Command:** `npm run balance` is a thin command outside the pure module. It reads a request (a preset name or a JSON file), splits the seed range across `worker_threads`, merges the partial reports, and writes JSON plus a Markdown summary.
- **Summary:** the Markdown summary shows each win rate with its CI and game count, reports draws separately, and marks played-win rate as correlational.
- **Presets**, each run under both `rules` and `planner`:
  - the pvp Warden mirror (calibration);
  - pve Warden vs Spider Queen;
  - coop vs Queen plus Baby Spiders.

  Presets live where tests can import them, because the smoke run (ticket 10) reuses them.
- **Reproducibility:** a run is reproducible from its request, and results are identical however the run is split across workers.
- **Type-checking:** the CLI is type-checked by `verify`.

**Blocked by:** 03 (Turn planner tracer), 08 (Balance metrics)

**Status:** resolved

- [x] `npm run balance <preset|file.json>` writes a JSON report and a Markdown summary
- [x] The seed range is split across worker threads, and the merged report equals a single-threaded run of the same request
- [x] The three presets exist, each under `rules` and `planner`, and can be imported by tests
- [x] The Markdown shows win rates with CIs and game counts, draws separately, and played-win rate flagged as correlational
- [x] `verify` type-checks the CLI
