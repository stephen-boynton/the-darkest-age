# Research: Symmetric AI enemy strategy and headless balance testing for The Darkest Age

**Context.** Enemies are chosen by `chooseEnemyIntent` (`src/rules/enemy-policy.ts`). It is a fixed four-pass rule list: close a pairable combo, stage any synergy card, play the first affordable action card at `targetIndices[0]`, end turn. `BattleSession.playAiTurn` (`src/session/battle-session.ts`) calls it once per intent. The policy already uses the same action space as humans, because `computeValidActions` (`src/rules/valid-actions.ts`) is "shared by the human-facing getValidActions gate, intent validation and the AI policy". So the enemy is already symmetric in what it may do. It is only weak at choosing. This doc looks at how to make it choose well, and how to measure whether classes, decks and cards are balanced, using thousands of seeded games run offline. The recommendations are fitted to what the engine offers today, audited in §0.

Data pulled 2026-09-28. Repo facts come from reading the source in this checkout (paths cited inline). One micro-benchmark was run locally with `node -e` and no repo changes. Framework and competition source code was read directly from GitHub: OpenSpiel, SabberStone, the Hearthstone-AI Competition, Metastone, Forge, Ludii, bottled_ai, sts_lightspeed, fishtest and fastchess. **Limitation:** the sandbox network policy returned HTTP 403 for arxiv.org, IEEE, ACM, AAAI, Springer, university/eprint hosts, GDC Vault, YouTube, Wikipedia and chessprogramming.org. For academic papers I therefore had only the abstract or summary text from the search index, not the full text. Those claims are marked **[abstract]**, and each is linked to the paper's owning page so it can be checked. The "Sources not reached" list at the end names them.

---

## 0. What the engine already offers (audit)

| Capability | Status in this repo | Where |
|---|---|---|
| Pure reducer | Yes. `resolve(state, intent, cards, config)` `structuredClone`s its input and returns `{ state, events }`; "the input is never mutated" | `src/rules/resolve.ts:7-12` |
| Seeded RNG | Yes. mulberry32-style `nextRandom` plus Fisher-Yates `shuffle`, used for the initial deck shuffle (chained in spec order) and discard reshuffles only | `src/rules/rng.ts`, `src/rules/battle.ts`, `drawCards` in `resolve.ts` |
| Valid-action enumeration | Yes, per card: `availableRows`, `unavailableReasons`, `targetIndices` (living enemies, or other living allies) | `src/rules/valid-actions.ts` |
| Hidden information | Enforced at the Session boundary only. `viewForSeat` hides other hands (`handCount`), deck order (`deckCount`), seed and `rngState`. `redactEventsForViewer` nulls other seats' `CardsDrawn.cardIds`. **The AI policy gets the raw `BattleState`**, deck order and `rngState` included | `battle-session.ts` (`viewForSeat`, `playAiTurn`) |
| Replay contract | Seed plus the human-only `intentLog` must replay byte-identically, because "the AI is deterministic". Any AI randomness must therefore come from state, or AI intents must be logged | `battle-session.ts:113-115`, `src/session/replay.ts`, SPEC "Determinism and Replay" |
| Determinism lint | `Math.random` is banned in all of `src/**`. `Date`, timers and `new Promise` are also banned in `src/rules/**` and `src/session/**` | `eslint.config.js:6-13` |
| Test runner | Root: `tsx --test test/**/*.test.ts` (node:test, not vitest). Only the card editor uses vitest. Integrated check: `npm run verify` (ADR 0004). No `.github/workflows` directory exists | `package.json`, `docs/adr/0004-integrated-check-workflow.md` |

Three structural facts decide most of what follows:

1. **Within its own turn, the AI faces almost no hidden information.** Hands are drawn at the owner's `TURN_START` (`drawCards(..., combatant.handDraw)`), and the whole unplayed hand is discarded at `TURN_END` (`discardHand`, `resolve.ts:222-241`). So whenever the AI is in `MAIN`, every other combatant's hand is empty. Discard and exhaust piles are public, and each seat's deck list is known from the lobby. The only uncertainty is the **order** of each draw pile. That order matters within a turn only for a `draw` effect, and no shipped card in `src/content/data/cards.json` currently has one. Across turns it decides what everyone draws next.
2. **A turn is small.** `handDraw` is 4 or 5, energy is 3 or 5, and there are at most four enemies (the lobby cap). A full turn is at most about 4 or 5 plays, so every distinct turn can be listed. Transposition dedup (the same end state reached by commutative orders) cuts the list sharply.
3. **Cloning is the cost floor.** A local micro-benchmark of `structuredClone` on a four-combatant state shaped like `BattleState` took **about 13 µs per clone** (Node v22.22.1, this sandbox). That makes each `resolve` call roughly 15 to 30 µs once effect logic is added, or about 35k to 70k resolves per second per core. This is an estimate; measure it on the real reducer.

**Verdict:** The engine already has the three things a search AI and a balance harness need: a pure reducer, a seeded RNG, and a shared legal-action generator. Two gaps must be closed first. (a) A search AI that calls `resolve` past `END_TURN` on the raw state would **cheat**: it would know deck order and `rngState`, so it would know future draws. (b) Search must spend a node or iteration budget, never wall-clock time, or replay breaks.

---

## 1. AI approaches for a symmetric card-battler enemy

### 1.1 Rule-based / utility scoring (what exists now)

The shipped policy is a fixed priority list. Mature card-game bots keep rules but compare *outcomes* rather than *moves*. bottled_ai, a Slay the Spire bot that its README reports at up to 52% win rate with Watcher, says: "In combat, the bot figures out what the outcome would be for each of the different ways it could play its hand (with a graph traversal and a simulation we constructed). Then, the bot picks the outcome it likes best". It also says: "To decide what the best outcome is, the bot weighs about 40 different values against each other". Source: https://github.com/xaved88/bottled_ai/blob/main/README.md

The comparator is a *lexicographic* ordered list: `battle_not_lost`, `battle_is_won`, … `least_incoming_damage`, … `most_energy`. Source: https://github.com/xaved88/bottled_ai/blob/main/rs/common/comparators/common_general_comparator.py

The same README says the bot has no hidden information: "No, it can only see what the player does."

Metastone's `GreedyOptimizeMove` is the one-action version: clone the context, apply each valid action, score the result with an `IGameStateHeuristic`, and keep the argmax. Source: https://github.com/demilich1/metastone/blob/master/game/src/main/java/net/demilich/metastone/game/behaviour/GreedyOptimizeMove.java

SabberStone's `AggroScore.Rate()` shows how simple a useful heuristic can be: ±∞ for won or lost, `(HeroHp - OpHeroHp) * 1000`, and small board terms. Source: https://github.com/HearthSim/SabberStone/blob/master/core-extensions/SabberStoneBasicAI/src/Score/AggroScore.cs

**Fit here.** Greedy *per intent* (one ply) is myopic for this ruleset. Staging a synergy slot, a `didNotDefendLastTurn` condition, or holding energy for a pairing all pay off only later in the turn or on a later turn. A heuristic that scores the end-of-turn state fixes most of that. It needs terms for a staged slot's expected combo or fallback value, incoming poison, and `expiringBlock`.

**Verdict:** Keep a utility heuristic as the core (and as the "Easy" setting), but score **states at end of turn**, not single intents.

### 1.2 Whole-turn search: enumerate or beam over the turn ("greedy one-turn lookahead")

SabberStone's `OptionNode.GetSolutions(game, playerId, scoring, maxDepth, maxWidth)` is exactly this pattern. Each node clones the game (`_game = game.Clone()`) and applies one task. Children are deduped by a state hash (`if (!optionNodes.ContainsKey(optionNode.Hash))`). Each depth keeps the top `maxWidth` by score (`OrderByDescending(p => p.Value.Score).Take(maxWidth)`), and end-turn nodes are collected as complete solutions. The example driver uses `maxDepth = 10`, `maxWidth = 14`. Sources: https://github.com/HearthSim/SabberStone/blob/master/core-extensions/SabberStoneBasicAI/src/Nodes/OptionNode.cs, https://github.com/HearthSim/SabberStone/blob/master/core-extensions/SabberStoneBasicAI/src/Program.cs

Metastone's `GameStateValueBehaviour` does a depth-2 recursive max over the agent's own consecutive actions, stopping when `simulation.getActivePlayerId() != playerId`, which means the turn has passed. Source: https://github.com/demilich1/metastone/blob/master/game/src/main/java/net/demilich/metastone/game/behaviour/threat/GameStateValueBehaviour.java

Choe & Kim (CoG 2019) make the same point about Hearthstone MCTS. They use state abstraction so the search space becomes a DAG, which handles "the commutativity of atomic actions". **[abstract]** https://dl.acm.org/doi/10.1109/CIG.2019.8848034

**Fit here.** This is the best fit for this engine:
- Within-turn transitions are deterministic for shipped content (§0 fact 1), so the search is exact without determinization. The one exception is a `draw` effect; stop expanding at a draw, or sample it (§1.4).
- The turn is small enough that full enumeration with a transposition key is feasible. The key can be `JSON.stringify` of the actor's hand, energy and slots plus everyone's hp, block and statuses. Keep a SabberStone-style `maxWidth` beam as a safety cap.
- Only `resolve` and `computeValidActions` are needed. It stays symmetric automatically: the same function serves any seat, human-controlled or not.
- Rough cost is (distinct end states) × (plays per turn) × ~20 µs. That stays well under 100 ms for the shipped decks, but benchmark it against the real reducer.

**Verdict:** **Recommended primary AI.** Plan the whole turn with deduped enumeration and a width cap, score the end-of-turn state with a heuristic, then emit the plan one intent per `chooseEnemyIntent` call. Re-plan each call; the plan is cheap to recompute and stays consistent.

### 1.3 Monte Carlo Tree Search

The Browne et al. MCTS survey (IEEE TCIAIG 2012) is the reference. Per the search-index text, it describes MCTS as combining "the precision of tree search with the generality of random sampling". It covers UCT, Kocsis & Szepesvári's use of UCB1 for tree selection, and the fact that MCTS can play "with only just the rules". **[abstract]** Paper pages: https://doi.org/10.1109/tciaig.2012.2186810 and PDF mirror http://cs.gettysburg.edu/~tneller/cs371/mcts-survey.pdf (not reached).

A primary implementation is reachable. OpenSpiel's `mcts.py` computes UCT as `total_reward / explore_count + uct_c * sqrt(log(parent)/explore_count)` and PUCT as `uct_c * prior * sqrt(parent)/(explore_count+1)`. Its `RandomRolloutEvaluator` takes `n_rollouts` and `max_length`. Source: https://github.com/google-deepmind/open_spiel/blob/master/open_spiel/python/algorithms/mcts.py

Metastone ships both `FlatMonteCarlo` (for each action, run `iterations` random playouts with `PlayRandomBehaviour`) and a UCT `MonteCarloTreeSearch` with `ITERATIONS = 500`. Both run on `context.clone()` of the full game, including hidden zones. Sources: https://github.com/demilich1/metastone/blob/master/game/src/main/java/net/demilich/metastone/game/behaviour/FlatMonteCarlo.java, https://github.com/demilich1/metastone/blob/master/game/src/main/java/net/demilich/metastone/game/behaviour/mcts/MonteCarloTreeSearch.java

Hearthstone results show that plain rollouts are weak, and that learned or heuristic guidance matters. Zhang & Buro (CIG 2017) "reduc[e] chance node branching factors by bucketing events with similar outcomes" and use "high-level policy networks for guiding" rollouts. **[abstract]** https://ieeexplore.ieee.org/document/8080452/

Świechowski, Tajmajer & Janusz (CIG 2018) report that "even simple neural networks" used for state evaluation and search guidance can "substantially improve the win rate and reduce the required computations". **[abstract]** https://doi.org/10.1109/CIG.2018.8490368

**Fit here.** Games last tens of turns and each rollout step costs a structured clone, so full-game random rollouts are expensive. About 150 resolves per game at ~20 µs is ~3 ms per rollout, so 500 iterations is ~1.5 s per decision. That is too slow for `playAiTurn`, which runs synchronously inside the human's `submitIntent`. MCTS only makes sense here if:
- its actions are **whole-turn plans** from §1.2 (macro-actions), not single intents;
- rollouts are **truncated** (a few turns) and end in the §1.2 heuristic;
- the rollout policy is the §1.2 greedy-turn planner or the current rule policy ("heavy playouts"), not uniform random.

**Verdict:** Not the first step. MCTS earns its place later, if balance runs show the one-turn planner making clearly multi-turn mistakes, such as never setting up cross-turn combos with allies.

### 1.4 Hidden information: determinization (PIMC) vs Information-Set MCTS

Cowling, Powley & Whitehouse (IEEE TCIAIG 2012, DOI 10.1109/TCIAIG.2012.2200894) introduce ISMCTS. Per the index text, determinization suffers from **strategy fusion**: per-world searches favour different actions, and the aggregate can be wrong for every world. It also suffers from **non-locality**: unlikely worlds, such as one where the opponent holds a winning card but doesn't play it, get outsized weight. In their experiments ISMCTS beats determinized UCT in *Lord of the Rings: The Confrontation* and Phantom (4,4,4). It is roughly on par in Dou Di Zhu, where "the effects of strategy fusion are not particularly large". **[abstract]** https://eprints.whiterose.ac.uk/id/eprint/75048/1/CowlingPowleyWhitehouse2012.pdf (not reached), IEEE: https://ieeexplore.ieee.org/document/6203567

The strategy-fusion and non-locality terms come from Frank & Basin (Artificial Intelligence 100, 1998). **[abstract]** https://doi.org/10.1016/S0004-3702(97)00082-9

Long, Sturtevant, Buro & Furtak (AAAI 2010) explain *when* plain PIMC works. It depends on "leaf correlation" and the "disambiguation factor", meaning how quickly hidden information is revealed. **[abstract]** https://ojs.aaai.org/index.php/AAAI/article/view/7562

Primary implementations of the mechanics:
- OpenSpiel's `ISMCTSBot` samples a world per iteration via `resample_from_infostate` (`sample_root_state`, `max_world_samples`). It keys tree nodes on `information_state_string()`, and exposes a `set_resampler(cb)` hook for game-specific samplers. Source: https://github.com/google-deepmind/open_spiel/blob/master/open_spiel/python/algorithms/ismcts.py. It cites Cowling et al. Its algorithms table lists IS-MCTS as partially supported ("~"): https://github.com/google-deepmind/open_spiel/blob/master/docs/algorithms.md
- The Hearthstone-AI Competition's `POGame` builds the agent's view by replacing the opponent's hand and deck with a placeholder card (`prepareOpponent`). It also hides newly drawn cards (`hideAdditionalCards`), and `Simulate()` runs tasks on a `game.Clone()` of that masked game. Source: https://github.com/ADockhorn/HearthstoneAICompetition/blob/master/core-extensions/SabberStoneBasicAI/src/PartialObservation/POGame.cs
- Counter-example to avoid: sts_lightspeed advertises "Tree Search (best result, knowing the state of the game's rng)". That is clairvoyant search, which is fine for analysis but not as a fair opponent. Source: https://github.com/gamerpuppy/sts_lightspeed/blob/master/README.md

**Fit here.** Facts 1 and 2 of §0 mean the disambiguation factor is very high. Opponents' hands are always empty when the AI acts, piles are public, and the only hidden state is draw-pile order, which reshuffles often with 9 to 13 card decks. Long et al.'s conditions for PIMC succeeding therefore hold. Strategy fusion can only arise across a `draw` effect or a turn boundary.

The practical recipe:
1. Build a **belief state**. Clone the state, then for every combatant reshuffle `deck` (the known multiset: deck list minus hand, discard and exhaust) with an **AI-private RNG**, and overwrite `rngState` with a fresh value from that RNG. This is the equivalent of OpenSpiel's `resample_from_infostate`.
2. Within-turn search needs no sampling. Past `END_TURN`, average over K determinizations (K = 8 to 32 is typical PIMC practice; tune it with §2's harness).
3. Seed the AI-private RNG deterministically from public state, for example a hash of `(turnNumber, activeIndex, public piles)`, so the replay contract still holds and the lint rule is respected.

**Verdict:** Use **determinization (PIMC)**, not ISMCTS. ISMCTS's advantage shows in games with strong strategy fusion, and this ruleset has little. Its information-set tree also has a much larger branching factor (the Dou Di Zhu result). The *must-do* part is the belief-state step. Without it, any lookahead past `END_TURN` reads the real deck order out of `BattleState`.

### 1.5 Difficulty tuning

Useful knobs, from most to least predictable:
- **Search budget.** Beam width or MCTS iterations, as a node count, never time (§1.6). fastchess even supports node-limited play, e.g. "one engine playing with 2 million nodes per move". Source: https://github.com/Disservin/fastchess/blob/master/man.md
- **Heuristic weights and terms.** For example, ignore synergy-slot value on Easy.
- **Restricted play.** Jaffe et al. (AIIDE 2012) measure a game element's impact as the win probability of an agent *restricted* from it against an unrestricted one. **[abstract]** https://ojs.aaai.org/index.php/AIIDE/article/view/12513. The same mechanism doubles as a difficulty knob ("never pairs combos", "always targets index 0", which is today's behaviour).
- **Noise.** Softmax or ε-choice among the top-k plans, drawn from the state-seeded AI RNG so replays still match.
- **Dynamic difficulty adjustment.** Demediuk et al. (CIG 2017) change MCTS's action selection and playout evaluation to target "a zero health difference outcome". **[abstract]** https://doi.org/10.1109/CIG.2017.8080415. This is a candidate for later, since it conflicts with "the Host raises difficulty by adding Baby Spiders" (`.scratch/classes/spec.md`).

Zook, Harrison & Riedl use MCTS agents at varied skill levels (budgets) to stand in for humans of different skill when playtesting a CCG ("Cardonomicon"). **[abstract]** https://arxiv.org/abs/1908.01423. That links difficulty levels directly to §2.

**Verdict:** Expose a single `AiProfile { beamWidth, weights, noise, restrictions }`. The same profiles become the skill tiers for balance runs.

### 1.6 Keeping it fast and replay-safe

- **Budget in nodes, not milliseconds.** `src/session/**` bans `Date` and timers by lint, and replay needs identical decisions on any CPU. An anytime search cut off by wall-clock time would be non-deterministic.
- **Location.** Search runs server-side inside `playAiTurn`, which is synchronous. Keep per-decision cost in the tens of milliseconds. The client never runs the AI; the client "never calls resolve()" (CONTEXT.md).
- **Cheaper transitions.** `resolve` clones at the seam, which is correct, so search pays one clone per node. That is fine for §1.2's small trees. If MCTS is ever adopted, add a rules-internal "apply in place" entry point for search. Treat that as an architectural change, and record it in an ADR.
- **What the AI may read.** Give the policy a `BattleView`-equivalent plus its own hand, or run the belief-state step first. `chooseEnemyIntent(state, …)` currently receives the raw state, so it could read deck order and `rngState`. The current rules don't use either, but a search AI would.

**Verdict:** One-turn search with a node budget and state-seeded determinization satisfies the replay contract and the lint rules with no architectural change.

---

## 2. Headless balance testing

### 2.1 Harness shape (prior art)

- **Metastone** has a GUI "simulation mode" (`gui/simulationmode/SimulateGamesCommand.java`, `SimulationResult.java`). It collects per-game `Statistic` values: `WIN_RATE, GAMES_WON, GAMES_LOST, DAMAGE_DEALT, HEALING_DONE, MANA_SPENT, CARDS_PLAYED, TURNS_TAKEN, ARMOR_GAINED, CARDS_DRAWN, FATIGUE_DAMAGE, …`. `GameStatistics.cardPlayed(card, turn)` keeps a card × turn histogram. Sources: https://github.com/demilich1/metastone/blob/master/game/src/main/java/net/demilich/metastone/game/statistics/Statistic.java, https://github.com/demilich1/metastone/blob/master/game/src/main/java/net/demilich/metastone/game/statistics/GameStatistics.java
- **Hearthstone-AI Competition:** "we will simulate all possible matchups for at least 100 games to determine the average win-rate for each agent", with round-robin tournaments. Source: https://github.com/ADockhorn/HearthstoneAICompetition/blob/master/README.md. Its `POGameHandler` alternates start player via `gameConfig.StartPlayer`, times each agent with a `Stopwatch`, and has a `maxTurns`/`repeatDraws` cutoff. Source: https://github.com/ADockhorn/HearthstoneAICompetition/blob/master/core-extensions/SabberStoneBasicAI/src/PartialObservation/POGameHandler.cs
- **Ludii's Evaluation module** defines game-level metrics directly:
  - `Balance` is "Similarity between player win-rates", computed as `1 - max |rate[a] - rate[b]|`.
  - `AdvantageP1` is the fraction of games player 1 won, counting draws as half.
  - There are also `DurationTurns`, `DurationTurnsStdDev`, `Drawishness` and `Completion`.

  Sources: https://github.com/Ludeme/Ludii/blob/master/Evaluation/src/metrics/single/outcome/Balance.java, https://github.com/Ludeme/Ludii/blob/master/Evaluation/src/metrics/single/outcome/AdvantageP1.java, and the `Evaluation/src/metrics/single/duration/` directory in the same repo.
- **Research use of AI-vs-AI balance.** de Mesentier Silva et al. ("Evolving the Hearthstone Meta", CoG 2019) analyse "win rates on match-ups across different decks" and evolve card changes so decks "approach equal, 50% win rates", while minimising changes. **[abstract]** https://arxiv.org/abs/1907.01623. Fontaine et al. (GECCO 2019) use MAP-Elites to map deck spaces for "design and rebalancing" of Hearthstone. **[abstract]** https://doi.org/10.1145/3321707.3321794. Hoover et al. list balance and playtesting among Hearthstone's AI challenges. **[abstract]** https://arxiv.org/abs/1907.06562
- **Caveat: the agent's skill affects the conclusions.** Metastone's own fitness function measures win rate over only 50 games, with an early exit after 10 games below 40% (`WinRateFitness.java`). That is fine for tuning an agent and too noisy for a balance verdict. Source: https://github.com/demilich1/metastone/blob/master/game/src/main/java/net/demilich/metastone/game/behaviour/threat/cuckoo/WinRateFitness.java. Zook et al. make skill an explicit axis for this reason. **[abstract]** https://arxiv.org/abs/1908.01423
- **Slay the Spire (developer source).** Anthony Giovannetti's GDC 2019 talk "'Slay the Spire': Metrics Driven Design and Balance" is the first-party account of Mega Crit's data-driven balancing, but it is built on *human* telemetry, not AI simulation. Slides: https://media.gdcvault.com/gdc2019/presentations/Giovannetti_Anthony_SlayTheSpire.pdf; session: https://schedule2019.gdconf.com/session/slay-the-spire-metrics-driven-design-and-balance-/865113 (both not reached; only the session summary was seen).

### 2.2 What to collect for this game

All of the following can be read from the `BattleEvent` stream and the final state. No engine changes are needed except where noted.

| Metric | Source in engine | Notes |
|---|---|---|
| Win rate per matchup (class × deck × class × deck, and per mode/seat layout) | `BattleEnded.winnerTeam` (`-1` = simultaneous wipe) | Report with a Wilson CI (§2.3). Count `-1` and turn-cap games as draws, the way Ludii counts draws as half-wins |
| First-mover advantage | Seat 0 always acts first (`createBattleFromSpecs` deals combatant 0 and starts at `activeIndex: 0`) | Equivalent to Ludii `AdvantageP1`. Every mode spec puts team 0 at index 0, so without seat rotation, team advantage and first-mover advantage are confounded |
| Game length (turns, rounds) and its spread | `TurnStarted.turnNumber` | Ludii `DurationTurns` / `DurationTurnsStdDev`; flag games that hit the harness's turn cap |
| Damage curves | `DamageDealt{amount, blocked}` per `turnNumber`, plus poison ticks | Per class: mean damage per round, % absorbed by block |
| Card play rate and play timing | `CardPlayed{cardId,row}` × turn | Metastone's card × turn histogram; split by row (action/synergy) |
| Played-win-rate / drawn-win-rate | `CardsDrawn`, `CardPlayed` joined to outcome | Correlational only (see verdict) |
| Synergy system health | `ComboFired`, `SynergyExpired`, `SynergyFizzled`, fallback damage | Directly answers SPEC open question: "If opponents cannot pair, synergy cards in pve and pvp never fire. Intended?" |
| Wasted resources | Energy left at `END_TURN`, cards discarded by `HandDiscarded` | Signals a weak AI or a bad energy curve |
| AI sanity | Rejections (`playAiTurn` throws on `AI intent rejected`), turn-cap hits, per-decision node counts | These become the CI smoke assertions |

**Verdict:** Played-win-rate is biased. Cards get played more in longer games and when the player is already ahead. Use it to flag cards for investigation, and use **ablation** as the causal test. Ablation here means Jaffe-style restricted play (§1.5), or a deck variant with card X swapped for a baseline card, compared on the same seeds.

### 2.3 Statistical rigor

- **Intervals.** Brown, Cai & DasGupta (Statistical Science 2001) show the textbook Wald interval's coverage is "erratic" and "cannot be trusted". They recommend Wilson or Jeffreys for small n and Agresti–Coull for larger n. **[abstract]** https://doi.org/10.1214/ss/1009213286. Use **Wilson**.
- **Sample sizes** (normal approximation at p = 0.5, 95%, computed here):

  | Games per cell | ±95% half-width |
  |---|---|
  | 100 | ±9.8 pp |
  | 500 | ±4.4 pp |
  | 1,000 | ±3.1 pp |
  | 2,500 | ±2.0 pp |
  | 10,000 | ±1.0 pp |

  The competition's 100 games per matchup (§2.1) is only enough to catch gross imbalance. To detect 55% vs 50% at α = 0.05 with 80% power, you need about **785 games** for one matchup against 50%. Comparing two independently sampled variants needs about **1,570 per arm**. Pairing on seeds (below) reduces this.
- **Seed control and pairing.** fastchess plays each opening twice by default: "Play N rounds of games where each game within the round uses the same opening", with colours swapped unless `-noswap` is set. Fishtest scores the *pair*, using a "pentanomial model" (ll, ld, dd/wl, wd, ww) that "leads to a substantial saving of testing resources compared to the trinomial model". Sources: https://github.com/Disservin/fastchess/blob/master/man.md, https://github.com/official-stockfish/fishtest/wiki/Fishtest-Mathematics

  For this game, pair each seed with the seats swapped. One caveat: `createBattleFromSpecs` chains the shuffle RNG **in spec order**, so swapping specs also changes both deals. Accept seed-level pairing, which still gives variance reduction, or give the harness per-combatant sub-seeds. The second option is a Rules change that affects replay compatibility, so it needs an ADR.
- **Mirror matches.** Warden vs Warden (the `pvp` mode spec) should come out 50% after seat swapping. A mirror that deviates from 50% measures first-mover advantage or harness bias, not class balance. Run it first as a calibration.
- **AI changes: sequential testing.** Fishtest uses GSPRT (a generalised SPRT) to stop "when they are statistically significant". fastchess exposes `-sprt elo0= elo1= alpha= beta=`. Sources: the Fishtest-Mathematics page and fastchess man.md above. Use this for "is AI v2 stronger than v1": play v2 against v1 on paired seeds until SPRT accepts or rejects.
- **Many cards means many tests.** When scanning every card or matchup for outliers, control the false discovery rate with Benjamini–Hochberg (JRSS-B 1995). **[abstract]** https://doi.org/10.1111/j.2517-6161.1995.tb02031.x
- **Skill tiers.** Report the key matchups under at least two AI profiles (§1.5). A class that only wins under the weak AI is a skill-floor issue, not an overpowered class (Zook et al.).

**Verdict:** Paired seeds with seat swap, Wilson CIs, 1,000 to 2,500 games per reported cell, SPRT for AI-strength changes, and BH across card scans.

### 2.4 Wiring it into this repo

- **Runner.** A plain Node script run through `tsx`, the same toolchain as `npm test`, and independent of node:test and vitest. `node:worker_threads` "are useful for performing CPU-intensive JavaScript operations" (https://nodejs.org/api/worker_threads.html). Each worker takes a seed range, so results don't depend on scheduling. `util.parseArgs` handles CLI flags with no dependency.
- **Throughput estimate.** About 150 resolves per game × ~20 µs is ~3 ms per game under the current rule policy, so 10k games take ~30 s on one core before parallelism. The planner in §1.2 multiplies that by its node count. Measure before committing to CI budgets.
- **Placement.**
  - Put the deterministic core (match runner, metrics fold) in a new pure module, e.g. `src/sim/`. It must stay under the `src/**` `Math.random` ban, which is useful. `src/sim/` sits beside Session, not inside Rules. It imports `createBattleSessionFromSpecs`, `combatantSpecFor` and `loadContentCatalog`, so the layer direction holds.
  - Put the CLI (timing, file output, workers) in `scripts/balance.ts`. `tsconfig.json` currently includes only `src` and `test`, so add `scripts`, or keep the CLI under `src/server/`-style tooling.
- **Policy injection.** `playAiTurn` hardcodes `chooseEnemyIntent`. Add an optional `policy` to `SessionOptions`, mirroring the existing test-only `resolve` override. The harness can then set every seat's `controller: 'ai'` with a different policy per seat, and a whole AI-vs-AI game runs through one `playAiTurn()` call.
- **CI smoke check.** There is no GitHub workflow. The contract is `npm run verify` (ADR 0004). Add a node:test file (`test/balance-smoke.test.ts`) that runs about 200 fixed seeds across the shipped mode specs and asserts:
  - every game terminates under a turn cap;
  - there are zero AI rejections;
  - seed + log replay equality holds for a sample;
  - mirror win rate lies within a loose band (e.g., 35–65%).

  The run is deterministic, so it can't be flaky. Keep the band loose so content edits don't break it. The full statistical report stays a separate `npm run balance` command, not part of `verify`.

**Verdict:** A pure `src/sim` core, a `scripts/balance.ts` CLI with worker threads, a small deterministic smoke test inside `verify`, and big runs on demand.

---

## Summary / Recommendation

- **AI.** Replace the four-pass rule list with a **whole-turn planner**: deduped enumeration of full turns through `resolve` and `computeValidActions`, a SabberStone-style width cap, and scoring by an end-of-turn heuristic. The heuristic should be an ordered comparator in the bottled_ai style, or weighted terms. It is exact within a turn for shipped content, symmetric by construction, and cheap.
- **Hidden information.** Always search from a **belief state** (reshuffled unseen draw piles plus a fresh `rngState`), never the raw `BattleState`. Use PIMC determinization for anything past `END_TURN`; ISMCTS is not warranted, because hidden information here is mostly just deck order and is revealed quickly.
- **Replay safety.** Node budgets only, and seed AI randomness from public state. Otherwise the human-only `intentLog` replay contract breaks.
- **MCTS.** Only later, with whole-turn plans as its actions, truncated rollouts and the heuristic as the rollout policy, and only if balance runs show multi-turn blunders.
- **Balance.** Seeded AI-vs-AI runs with seat-swapped pairs, Wilson CIs, 1,000 to 2,500 games per cell, mirror-match calibration, ablation for card impact, SPRT for AI-strength changes, and BH when scanning many cards.

**Concrete next steps**
1. `src/rules/enemy-policy.ts`: add `planTurn(state, cards, config, combatantIndex, profile)` returning `Intent[]`. `chooseEnemyIntent` returns `plan[0]` and re-plans each call. Keep the current pass order as the `easy` profile. Satisfy the existing expectations in `test/enemy-policy.test.ts` through that profile (SPEC: "EnemyPolicy pass order").
2. New `src/rules/belief.ts`: `determinize(state, viewerIndex, aiSeed)` reshuffles every combatant's `deck` (the known multiset) with a private `nextRandom` stream and replaces `rngState`. Add a test that the output never equals the true future draw order across many seeds, and that same input gives same output.
3. `src/session/battle-session.ts`: add `SessionOptions.policy?` (default `chooseEnemyIntent`), mirroring `SessionOptions.resolve`. Add a replay test in `test/replay.test.ts` using a non-default policy.
4. New `src/sim/` (pure): `runMatch(specs, seed, policies) → { winnerTeam, turns, events }` and `foldMetrics(events)` for the §2.2 table. New `scripts/balance.ts` CLI: seat-swapped seed pairs, `worker_threads`, and a JSON + Markdown report with Wilson CIs. Add `"balance": "tsx scripts/balance.ts"` to `package.json` and `scripts` to `tsconfig.json` `include`.
5. New `test/balance-smoke.test.ts`, run by the existing `npm test` inside `npm run verify`: about 200 fixed seeds; asserts termination, no AI rejections, replay equality and a loose mirror band.
6. First measurements: the pvp Warden mirror (first-mover advantage); pve Warden vs Spider Queen and coop vs Queen+N Baby Spiders under `easy` and `planner` profiles; the synergy fire rate under `comboScope: 'team'`. The last one answers SPEC's open question on whether synergy cards ever fire in pve/pvp.
7. Record the belief-state and node-budget rules in a new ADR under `docs/adr/`, and add **AI profile** and **Belief state** entries to `CONTEXT.md`.

**Sources not reached** (403 from the sandbox network policy; claims above rely on their abstracts via the search index):
- Cowling/Powley/Whitehouse ISMCTS full text (whiterose.ac.uk, IEEE)
- Browne et al. MCTS survey PDF
- Long et al. AAAI 2010 PIMC
- Frank & Basin 1998
- Zhang & Buro 2017
- Świechowski et al. 2018
- Choe & Kim 2019
- Santos et al. 2017
- Dockhorn & Mostaghim "Introducing the Hearthstone-AI Competition" (arXiv 1906.04238). The competition README and source on GitHub were read instead.
- de Mesentier Silva et al. 2019
- Fontaine et al. 2019
- Hoover et al. 2020
- Jaffe et al. 2012
- Zook et al. 2019
- Demediuk et al. 2017
- Kowalski & Miernik 2023 (LOCM summary)
- Brown/Cai/DasGupta 2001
- Benjamini–Hochberg 1995
- Mega Crit GDC 2019 slides and video
- openspiel.readthedocs.io, chessprogramming.org, Wikipedia

GitHub-hosted primary sources (source code, READMEs, wikis) and nodejs.org were reachable and were read directly.
