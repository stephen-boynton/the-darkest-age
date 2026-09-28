# 02: Balance run tracer: win rates

**What to build:** The tracer bullet for **Balance run**. A new pure Sim module exposes `runBalance(request) → BalanceReport`. It plays seeded AI-vs-AI battles headlessly and reports who wins, how often, and how confident we can be.

- **Layering:** Sim sits beside Session in the layer map. It may import Content, Rules and Session, and nothing imports it except the CLI (ticket 09) and tests. The determinism lint rules that apply to Rules and Session (no `Date`, no timers, no `Math.random`, no `Promise`) are extended to it.
- **Request:** matchups (a name, seats of `{ team, classId, deckId?, aiProfile }`, optional `comboScope`), a seed range `{ from, count }` and a `turnCap`. Every seat is AI-controlled.
- **Driving battles:** the session's `playAiTurn` loops until a human seat is active, so with all seats AI a single call would play the whole battle and a turn cap could never stop it. The run therefore steps through intents itself: it asks the policy for one intent, submits it, and checks the cap.
- **Seat swapping:** each seed runs twice, once in the matchup's seat order and once with the teams' seats swapped so the other team acts first. Seed-level pairing is accepted, and per-combatant sub-seeds are out of scope.
- **Outcomes:** a battle that reaches the turn cap stops and counts as a turn-cap draw. A `winnerTeam` of -1 counts as a wipe draw. An AI rejection is recorded in `health` and that battle is dropped from win rates, without aborting the run.
- **Report (this ticket's subset):** per matchup, `games`, `teamWins`, `draws { wipe, turnCap }`, `winRateCI` (Wilson 95%), `firstMoverWinRate`, `rounds { mean, sd }` and `health { rejections, turnCapHits }`. Ticket 08 adds the remaining metrics.
- **Merge:** reports over disjoint seed ranges merge exactly. All counts and sums are kept so CIs and spreads can be recomputed on merge, which means splitting a run across workers can't change its numbers.
- **Docs:** CONTEXT.md gains **Balance run**, and the layer description gains Sim.

**Blocked by:** 01 (AI profile in battle state)

**Status:** resolved

- [x] `runBalance` is pure and synchronous, and the lint rules reject nondeterminism in the Sim module
- [x] Determinism: the same request gives a deep-equal report
- [x] Merge invariance: a run over N seeds equals the merge of runs over two disjoint halves
- [x] Seat swapping doubles the games and balances which team moved first
- [x] A Warden mirror under `rules` lands within a loose band
- [x] A matchup built never to end (for example, block-only decks) produces turn-cap draws
- [x] Wilson intervals match known reference values
- [x] A rejected AI intent shows up in `health.rejections` and doesn't abort the run
- [x] CONTEXT.md defines **Balance run** and places Sim in the layers
