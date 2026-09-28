Status: ready-for-agent

# Enemy AI turn planning and headless balance runs

Research: [research-symmetric-ai-and-headless-balance.md](research-symmetric-ai-and-headless-balance.md)

## Problem Statement

The enemy is easy to beat and hard to reason about. Each call to the EnemyPolicy walks a fixed pass order: close a pairable combo, stage any synergy card, play the first affordable action card at the first valid target, end turn. It never compares what its plays add up to by the end of the turn. It stages synergy cards whether or not staging helps. It always hits the first living enemy, even when another enemy is one hit from death. And it spends block, poison and combo cards in hand order, not by value. Playtesters can see this, and it makes pve and coop feel flat.

The second problem is that nobody can tell whether the game is balanced. HP and energy values in the mode specs are marked as "placeholders for balancing". Classes now carry their own stats and decks, but the only way to judge a class, deck or card is to play it by hand a few times. That is far too few games to separate a real imbalance from luck. SPEC's open question ("If opponents cannot pair, synergy cards in pve and pvp never fire. Intended?") is marked as blocking balancing, and there's no data to answer it. First-mover advantage is unmeasured, and because team 0 always acts first, it's confounded with team strength.

## Solution

The enemy gets a **turn planner**. On each decision it considers every distinct way to play out the rest of its turn, using the same valid actions and the same rules resolution a human's plays go through. It scores the state each plan leaves at end of turn and plays the first step of the best plan. It re-plans on every call, so it stays correct if a play turns out differently than expected. It decides from what its seat could legitimately know. Other combatants' hidden draw order and the RNG state are replaced by a **belief state** before planning, so it can never "know" what anyone will draw. The planner's work is bounded by a node budget, never by time, so every decision stays deterministic and replays remain byte-identical.

How an AI seat plays is set by its **AI profile**, a named setting carried on the combatant. The current pass order survives as the `rules` profile. The `planner` profile is the new turn planner. Profiles also act as skill tiers for balance testing.

A **balance run** plays thousands of seeded AI-vs-AI battles headlessly. It takes a list of matchups (class, deck and AI profile per seat), a seed range and a turn cap. Each seed is played twice with the teams' seats swapped. It returns a report with:
- win rate per matchup, with Wilson 95% confidence intervals;
- first-mover advantage;
- game length;
- damage and block per round per class;
- card play rates and timing;
- synergy outcomes (combos fired, expired, fizzled);
- wasted energy;
- AI health (rejections, turn-cap hits).

A developer runs it from the command line. A small fixed-seed smoke run is part of the integrated check, so a rules or content change that makes the AI hang, crash or submit illegal intents fails `verify`.

## User Stories

1. As a player, I want the enemy to plan its whole turn before acting, so that its plays work together instead of being made one at a time in hand order.
2. As a player, I want the enemy to finish off a nearly dead hero when it can, so that fights feel like the enemy is trying to win.
3. As a player, I want the enemy to choose between attacking and defending based on what it faces, so that it doesn't throw away block or HP.
4. As a player, I want the enemy to stage a synergy card only when staging is worth more than its alternatives, so that its synergy play looks intentional.
5. As a player, I want the enemy to close a combo with an ally when that is its best play, so that coop enemies with allies feel coordinated.
6. As a player, I want the enemy to spend its energy well, so that it doesn't end its turn with value left unused for no reason.
7. As a player, I want the enemy never to know my upcoming draws or its own deck order, so that I'm playing against a fair opponent, not a clairvoyant one.
8. As a player, I want the enemy to take its turn without a noticeable pause, so that the pace of battle doesn't change.
9. As a player, I want the enemy to still play everything it can profitably afford each turn, so that the turn-end discard doesn't make it passive (classes spec story 22).
10. As a player in pvp, I want neither seat to have a smarter or better-informed AI than the rules allow, so that AI seats stay symmetric with human seats.
11. As a Host, I want an AI seat's play style to come from its AI profile, so that an encounter's difficulty is set in one place.
12. As a Host, I want added enemies and mode-spec AI seats to keep working with no extra setup, so that existing rooms and modes still start battles.
13. As a developer, I want a battle with any AI profile to replay byte-identically from its seed and the human intent log, so that replay stays trustworthy for debugging.
14. As a developer, I want the AI profile carried on the combatant in the battle state, so that replay needs no extra input to rebuild AI behaviour.
15. As a developer, I want the current pass-order behaviour preserved as the `rules` profile, so that I have a weak baseline and the SPEC's pass-order tests still describe something real.
16. As a developer, I want the turn planner bounded by a node budget, so that its decisions never depend on CPU speed or timers.
17. As a developer, I want the planner to merge plays that reach the same state, so that the node budget goes to distinct outcomes.
18. As a developer, I want the planner to reach its decisions only through the shared valid-action enumeration and the rules resolve seam, so that it can never attempt an illegal play.
19. As a developer, I want the planner's decisions to be unchanged when only hidden information differs (other combatants' deck order, its own deck order, the RNG state), so that the no-cheating guarantee is testable.
20. As a developer, I want same state plus same profile to always give the same intent, so that the AI stays deterministic.
21. As a developer, I want the planner to cope with a `draw` effect mid-turn without peeking, so that future cards that draw don't open a hole in the hidden-information guarantee.
22. As a developer, I want profile settings (budget, scoring weights) to live as data in one place, so that tuning the AI doesn't mean editing search code.
23. As a designer, I want to run a balance run from the command line with a list of matchups and a seed count, so that I can measure a change in minutes rather than by hand playtesting.
24. As a designer, I want each matchup to name the class, deck and AI profile of every seat, so that I can test any combination the lobby could produce.
25. As a designer, I want every seed played twice with the teams' seats swapped, so that first-mover advantage doesn't masquerade as class strength.
26. As a designer, I want win rates reported with Wilson 95% confidence intervals and game counts, so that I know whether a difference is real.
27. As a designer, I want simultaneous wipes and turn-cap games counted as draws and reported separately, so that stalemates are visible instead of silently skewing win rates.
28. As a designer, I want first-mover advantage reported per matchup, so that I can see how much acting first is worth.
29. As a designer, I want game length (mean and spread, in rounds) per matchup, so that I can spot fights that are too short or drag on.
30. As a designer, I want damage dealt, damage absorbed by block, and poison damage per round per class, so that I can compare classes' damage curves.
31. As a designer, I want each card's play rate by row and the turn it's typically played on, so that I can find dead cards and must-plays.
32. As a designer, I want each card's win rate when played, clearly flagged as correlational, so that I can shortlist cards to investigate without mistaking it for causation.
33. As a designer, I want to compare two decks that differ by one card on the same seeds, so that I can measure a card's real impact by swapping it out.
34. As a designer, I want synergy outcomes (staged, combos fired, expired with fallback, fizzled) per matchup and comboScope, so that I can answer the SPEC open question about synergy in pve and pvp.
35. As a designer, I want energy left unspent at turn end and cards discarded unplayed, so that I can tell a bad energy curve from a weak AI.
36. As a designer, I want the key matchups reported under both the `rules` and `planner` profiles, so that I can tell a skill-floor problem from an overpowered class.
37. As a designer, I want a mirror matchup (for example, Warden vs Warden) to serve as calibration, so that I trust the harness before trusting its verdicts.
38. As a designer, I want the report as machine-readable JSON plus a readable Markdown summary, so that I can both diff runs and skim them.
39. As a designer, I want a run to be reproducible from its request (matchups, seed range, turn cap), so that I can re-run it after a change and compare like with like.
40. As a designer, I want large runs to use all CPU cores, so that thousands of games finish quickly.
41. As a designer, I want results to be identical however the run is split across workers, so that parallelism never changes the numbers.
42. As a developer, I want a small fixed-seed smoke run inside `verify`, so that a change that makes the AI crash, hang or submit a rejected intent fails the build.
43. As a developer, I want the smoke run to also check replay equality for a sample of its battles, so that a change that breaks determinism is caught.
44. As a developer, I want the smoke run's mirror win-rate band to be loose, so that ordinary content tuning never breaks the build.
45. As a developer, I want a turn cap that ends a runaway battle as a draw in the harness, so that one degenerate matchup can't hang a run.
46. As a developer, I want the balance core to be pure and deterministic under the same lint rules as Rules and Session, so that its results are trustworthy and reproducible.

## Implementation Decisions

**Seams (agreed).** There are two test seams:
1. The existing Rules policy function, `chooseEnemyIntent(state, cards, config) → Intent`, keeps its signature. The profile is read from the active combatant. The belief state, planner and scoring are internal to it.
2. One new pure Sim seam: `runBalance(request) → BalanceReport`.

The Session API is unchanged.

**AI profile in the battle state.**
- `CombatantSpec` and `Combatant` gain an optional `aiProfile` (a profile id string). The id lives in the battle state, so the existing `replay(initial, cards, intents)` rebuilds AI behaviour with no new input, and an AI-vs-AI battle can give each seat a different profile.
- An absent `aiProfile` means the default profile. The default is `planner`, so shipped enemies get the improvement. Human seats ignore the field.
- Mode-spec seats and added enemies may name a profile. Class-to-spec flattening copies it through. Classes don't carry a profile: how a seat plays is a seat or encounter choice, not a property of the class.

**Profile definitions.**
- Profiles are a closed, named table of data in Rules: `rules` and `planner` to start.
- Each entry holds the search kind (pass order or turn plan), a node budget, and scoring weights.
- An unknown profile id is a construction-time error, consistent with how unknown class ids fail.

**`rules` profile.** This is exactly today's pass order. Existing pass-order tests move under it unchanged. SPEC's "EnemyPolicy pass order" checklist item now describes this profile.

**Turn planner (`planner` profile).**
- **Candidate plays.** From the active combatant's current state, list the candidate plays from `computeValidActions`: each card × available row × valid target, plus `END_TURN`. Apply each through `resolve`.
- **Expansion.** Expand until `END_TURN` or the battle ends. Take the planner's own `END_TURN` as the leaf and score the state before the rules process other combatants' turns.
- **Deduplication.** Children that reach the same position are merged by a transposition key. The key covers the actor's hand, energy and synergy slots, and every combatant's hp, block, expiring block and statuses.
- **Node budget.** It is a count of `resolve` calls. When it's exhausted, keep a width cap: the best-scoring states at each depth, which is the SabberStone `OptionNode` pattern from the research note.
- **Output.** The call returns the first intent of the best plan. Each call re-plans, so there is no plan state held between calls. Ties break by a stable ordering (lowest card index, then action row before synergy, then lowest target index).

**End-of-turn scoring.** Scoring is lexicographic with weighted terms beneath:
1. Battle won beats battle not lost, which beats battle lost.
2. Then a weighted sum of:
   - enemy team HP lost;
   - own team HP preserved;
   - own block that will still stand when enemies act;
   - poison and other statuses applied, and their expected remaining value;
   - value of this seat's staged synergy slots (expected combo or fallback value, discounted);
   - enemies killed;
   - a small penalty for unspent energy when a positive-value play was available.

Weights live in the profile. Scoring reads only the state the planner is allowed to see.

**Belief state (no cheating).**
- Before planning, the policy builds a belief state from the real state. Every combatant's draw pile is replaced by a reshuffle of its known multiset, and `rngState` is replaced.
- Both are drawn from an AI-private seeded RNG. It is seeded from public state only (for example, turn number, active index and public piles), so decisions are deterministic, replay-safe and independent of hidden information.
- Other combatants' hands are empty during the AI's MAIN phase by rule. The belief state asserts this, and if it ever stops holding, it hides them.
- A `draw` effect during planning therefore draws from the belief state, not the real deck.
- Planning past the planner's own turn (opponents' turns, multi-sample determinization) is out of scope.

**Determinism.**
- There is no wall-clock budget, no `Math.random`, no timers.
- The existing replay contract (seed plus human intent log) must hold for every profile.
- Nothing is added to the intent log.

**Balance run (new pure Sim module).** It sits beside Session in the layer map: it may import Content, Rules and Session, and nothing imports it except the CLI and tests. The determinism lint rules that apply to Rules and Session are extended to it.

The request and report have this shape:

```
BalanceRequest {
  matchups: Array<{
    name: string;
    seats: Array<{ team; classId; deckId?; aiProfile }>;
    comboScope?;
  }>;
  seeds: { from: number; count: number };
  turnCap: number;
}
BalanceReport {
  request;
  matchups: Array<{
    name;
    games;
    teamWins: { [team]: count };
    draws: { wipe; turnCap };
    winRateCI: { [team]: [lo, hi] };
    firstMoverWinRate;
    rounds: { mean; sd };
    perClass: { damagePerRound; blockAbsorbedPerRound; poisonPerRound };
    perCard: { playRate: { action; synergy }; meanTurnPlayed; playedWinRate };
    synergy: { staged; combosFired; expired; fallbacksFired; fizzled };
    waste: { energyUnspentPerTurn; cardsDiscardedPerTurn };
    health: { rejections; turnCapHits };
  }>;
}
```

- Every seat in a balance run is AI-controlled.
- Each seed runs twice: once in the matchup's seat order, and once with the teams' seats swapped so the other team acts first.
- Metrics are folded only from the `BattleEvent` stream and final states.
- A battle that reaches the turn cap stops and counts as a turn-cap draw. A `winnerTeam` of -1 counts as a wipe draw.
- An AI rejection is recorded in `health` and that battle is dropped from win rates; it does not abort the run.
- Reports over disjoint seed ranges merge exactly (all counts and sums, with CIs recomputed on merge), so how a run is split across workers can't change its numbers.

**Balance CLI.**
- A thin command outside the pure module, exposed as `npm run balance`. It reads a request (a preset name or a JSON file), splits the seed range across `worker_threads`, merges the partial reports, and writes JSON plus a Markdown summary.
- The Markdown summary shows each win rate with its CI, and marks played-win-rate as correlational.
- Presets:
  - the pvp Warden mirror (calibration);
  - pve Warden vs Spider Queen;
  - coop vs Queen plus Baby Spiders.

  Each runs under both `rules` and `planner`.
- The CLI is type-checked by the integrated check.

**Docs.**
- A new ADR records three decisions: the AI profile lives in battle state, the AI plans from a belief state, and the AI is budgeted in nodes, never time.
- CONTEXT.md gains **AI profile**, **Turn planner**, **Belief state** and **Balance run**.
- SPEC's EnemyPolicy section is updated to describe profiles.

## Testing Decisions

- **What a good test is.** A good test drives a public seam and asserts on what it returns: the intent chosen, or the report produced. Tests don't assert on search internals (node order, transposition keys, intermediate scores) or on specific scoring weights, so tuning weights never breaks them. Scenario tests build small hand-picked states with inline card maps, the way the existing enemy-policy tests do.
- **Policy seam: `chooseEnemyIntent` with the `rules` profile.** The existing pass-order tests continue to pass unchanged.
- **Policy seam: `chooseEnemyIntent` with the `planner` profile.** Scenario tests cover:
  - it takes a lethal play over a bigger non-lethal one;
  - it targets the enemy it can kill rather than the first one;
  - it chooses defend when the only alternative leaves it dead;
  - it closes a pairable combo when that scores best, and declines to stage when staging is worse;
  - it doesn't end turn with a positive-value affordable play unused;
  - every intent it returns is accepted by the session (no rejections across many generated states);
  - it returns the same intent for the same state and profile.
- **No-cheating property test.** For many seeds, build two states that differ only in hidden information: any combatant's deck order, and `rngState`. Assert the planner returns the same intent for both. Include a scenario with a `draw` card in hand.
- **Budget test.** With a tiny node budget, the planner still returns a legal intent. Assert the budget through a counting `resolve` wrapper only if that can be done without widening the seam; otherwise rely on the Sim smoke run's health counters.
- **Replay.** Existing replay tests must pass. Add a case where AI seats use the `planner` profile, and one pvp case where both seats are AI with different profiles, each replaying byte-identically from the initial state and log. Prior art: the replay equality tests and the full-battle driver helper in `replay.test.ts`.
- **Sim seam: `runBalance`.**
  - Determinism: the same request gives a deep-equal report.
  - Merge invariance: one run over N seeds equals the merge of runs over two disjoint halves.
  - Seat swapping doubles games and balances which team moved first.
  - A mirror matchup lands within a loose band.
  - The turn cap produces turn-cap draws on a matchup built never to end (for example, block-only decks).
  - Wilson intervals match known reference values.
  - Synergy counters are non-zero on a matchup built so combos fire.
- **Smoke run inside `verify`.** A node:test file runs about 200 fixed seeds across the shipped presets and asserts:
  - zero rejections;
  - zero hangs (every battle ends or hits the cap);
  - replay equality for a sample;
  - the mirror band is loose (for example, 35–65%).

  It is deterministic, so it can't be flaky. The full statistical run stays on demand and is not part of `verify`.
- **Prior art.**
  - Tests use node:test with `node:assert/strict`.
  - Existing enemy-policy tests supply the inline card and state builders; the replay tests supply the full-battle driver.
  - The shared content fixture catalog serves catalog-backed battles.
  - The integration round-trip test shows how a test runs over shipped content.

## Out of Scope

- MCTS or any search past the planner's own turn, including opponent modelling and multi-sample determinization across turn boundaries. Revisit only if balance runs show the planner making multi-turn blunders.
- Letting the Host choose an AI profile per seat in the room lobby. The profile is set in mode specs, added-enemy defaults and balance requests only. A lobby control is a follow-up.
- Difficulty tiers beyond `rules` and `planner`, randomised or noisy play, and dynamic difficulty adjustment.
- Automated tuning of content or AI weights (evolutionary rebalancing, MAP-Elites deck search).
- Sequential tests (SPRT) for AI-strength comparisons, and false-discovery correction across card scans. The report supplies the counts they would need.
- Per-combatant sub-seeds for deal-level pairing when seats swap. Seed-level pairing is accepted; changing battle creation's RNG chaining would affect replay compatibility and needs its own ADR.
- A CI workflow. The contract remains `verify`.
- Any client or UI change, and any change to what a seat's BattleView reveals.

## Further Notes

- Contradicts nothing in the existing ADRs. It extends SPEC's "EnemyPolicy pass order": the pass order becomes one profile rather than the only policy, and the SPEC should be edited to match.
- The research note estimates about 13 µs per state clone and about 3 ms per game under the pass-order AI. The planner multiplies per-decision cost by its node count. Measure on the real reducer before fixing the default budget. The target is tens of milliseconds per decision on the server, because the AI plays inside the human's `submitIntent` call.
- The first real use of the balance run should be the synergy question in SPEC's open questions: combo fire rate in pve and pvp under `comboScope: 'team'` versus `'any'`.
- Played-win-rate is biased: cards get played more in longer games and when already ahead. Use it only to shortlist cards. The causal check is a deck-swap comparison on the same seeds (user story 33).
