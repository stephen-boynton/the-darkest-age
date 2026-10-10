import { createBattleFromSpecs } from '../rules/battle.js';
import { chooseEnemyIntent } from '../rules/enemy-policy.js';
import { hitChance } from '../rules/roll.js';
import { defaultComboScope } from '../rules/types.js';
import type { BattleEvent, BattleOpening, BattleState, CardDefinition, ComboScope, CombatantSpec, Intent, RulesConfig } from '../rules/types.js';
import { BattleSession } from '../session/battle-session.js';
import { combatantSpecFor } from '../content/classes.js';
import type { ContentCatalog } from '../content/catalog.js';

/** One seat of a matchup: every seat in a balance run is AI-controlled. */
export interface BalanceSeat { team: number; classId: string; deckId?: string; aiProfile: string }
/** A matchup's seats and the rules it overrides; an absent `opening` rolls round 1 as plain initiative. */
export interface BalanceMatchup { name: string; seats: BalanceSeat[]; comboScope?: ComboScope; opening?: BattleOpening }
/**
 * What a balance run plays: each matchup over each seed in the range, twice (the second time with the teams' seats
 * swapped). The matchup's opening decides who acts first; the swap varies the seat-order tiebreaks and RNG draws, and
 * keeps team numbers, so an opening's team is the same side in both games.
 */
export interface BalanceRequest {
  matchups: BalanceMatchup[];
  seeds: { from: number; count: number };
  /** A battle still going when the round number passes this stops as a turn-cap draw. */
  turnCap: number;
}

/** The games a request plays: every seed twice (seats swapped), for each matchup. */
export function gamesInRequest(request: Pick<BalanceRequest, 'matchups' | 'seeds'>): number {
  return request.seeds.count * 2 * request.matchups.length;
}

/**
 * Raw counts and sums for one matchup. Every derived figure in the report is computed from these, so reports
 * over disjoint seed ranges merge exactly.
 */
export interface MatchupTotals {
  /** Battles that finished or hit the turn cap; rejected and stalled battles are dropped. */
  games: number;
  teamWins: Record<number, number>;
  wipeDraws: number;
  turnCapDraws: number;
  /** Games in which each team acted first: the team of round 1's first entry. */
  movedFirst: Record<number, number>;
  firstMoverWins: number;
  roundsSum: number;
  roundsSquaredSum: number;
  rejections: number;
  /** Battles stopped because one turn ran past the intent cap: the AI would never have ended it. */
  stalls: number;
  /** Keyed by class id. */
  perClass: Record<string, ClassTotals>;
  /** Keyed by card id. */
  perCard: Record<string, CardTotals>;
  /** Keyed by card id, then by die (`"d6/4+"`); holds only cards that rolled. A card whose die changed between merged runs keeps a row per die. */
  perCardRolls: Record<string, Record<string, RollTotals>>;
  combo: ComboTotals;
  waste: WasteTotals;
}
export interface ClassTotals {
  /** Damage its seats dealt (hp lost plus blocked), poison ticks excluded. */
  damage: number;
  /** Damage its seats' block absorbed. */
  blockAbsorbed: number;
  /** Poison damage its seats took. */
  poison: number;
  /** HP loss its seats' own cards cost them; never counted as damage dealt or poison. */
  hpLoss: number;
  /** Times its seats' trait acted (TraitTriggered). */
  traitTriggers: number;
  /** What those triggers were worth: block a startingBlock granted plus damage a firstDamageImmunity negated. */
  traitAmount: number;
  /** Rounds summed over its seats: the per-round denominator. */
  seatRounds: number;
}
export interface CardTotals {
  drawn: number;
  playedAction: number;
  playedStage: number;
  /** Round numbers summed over its plays. */
  turnSum: number;
  /** Games in which a team played it at least once, counted per team. */
  playedGames: number;
  /** Of those, the games that team won. */
  playedWins: number;
}
export interface RollTotals {
  rolls: number;
  hits: number;
  /** Of the hits, those whose roller's team won the game (draws count as not won). */
  hitWins: number;
  /** Of the misses, those whose roller's team won the game. */
  missWins: number;
}
export interface ComboTotals {
  /** Stage plays that staged a slot rather than pairing. */
  staged: number;
  combosFired: number;
  /** Of the combos fired, those a combatant made with their own earlier slot (a self-combo). */
  selfCombos: number;
  /** Slots that expired unpaired at a turn boundary (a slot replaced by a new stage is not counted). */
  expired: number;
  /** Expiries whose owner was alive, so the card's normal action played. */
  unpairedPlayed: number;
  fizzled: number;
}
export interface WasteTotals {
  /** Completed turns: a battle's last, unfinished turn is not counted. */
  turns: number;
  energyUnspent: number;
  cardsDiscarded: number;
}

export interface MatchupReport {
  name: string;
  games: number;
  teamWins: Record<number, number>;
  draws: { wipe: number; turnCap: number };
  /** Wilson 95% interval on each team's win rate over all games (draws count as not won). */
  winRateCI: Record<number, [number, number]>;
  movedFirst: Record<number, number>;
  /** The share of decisive games won by the team that acted first; null when no game was decisive. */
  firstMoverWinRate: number | null;
  rounds: { mean: number; sd: number };
  /**
   * Keyed by class id. Damage dealt counts hp lost plus blocked; block absorbed, poison and HP loss are what the class's seats took;
   * trait amount is block its trait granted plus damage it negated.
   */
  perClass: Record<string, { damagePerRound: number; blockAbsorbedPerRound: number; poisonPerRound: number; hpLossPerRound: number; traitAmountPerRound: number }>;
  /**
   * Keyed by card id. Play rate is plays in that row per draw; the mean turn is the round number of its plays. Played-win
   * rate is correlational only: cards get played more in long games and by the side already ahead.
   */
  perCard: Record<string, { playRate: { action: number; stage: number }; meanTurnPlayed: number | null; playedWinRate: number | null }>;
  /**
   * Keyed by card id, then by die (`"d6/4+"`); only cards that rolled. The stated hit rate is the die's exact odds;
   * nothing is flagged when it falls outside the interval. The win rates after a hit and after a miss are per roll
   * and correlational only, like played-win rate; their gap is a rough measure of how much the roll swings games.
   */
  perCardRolls: Record<string, Record<string, RollReport>>;
  combo: ComboTotals;
  /** The matchup's combo scope, which combo outcomes depend on. */
  comboScope: ComboScope;
  /** How the matchup's round 1 was ordered, which the first-mover figures depend on. */
  opening: BattleOpening;
  waste: { energyUnspentPerTurn: number; cardsDiscardedPerTurn: number };
  health: { rejections: number; turnCapHits: number; stalls: number };
  totals: MatchupTotals;
}

export interface RollReport {
  rolls: number;
  hits: number;
  hitRate: number;
  statedHitRate: number;
  /** Wilson 95% interval on the hit rate. */
  hitRateCI: [number, number];
  /** Null when there were no hits (or, after a miss, no misses). */
  winRateAfterHit: number | null;
  winRateAfterMiss: number | null;
}

export interface BalanceReport { request: BalanceRequest; matchups: MatchupReport[] }

/** The content a balance run deals from. */
export type BalanceCatalog = Pick<ContentCatalog, 'cards' | 'decks' | 'classes'>;
/** An AI decision function with the policy seam's signature. */
export type BalancePolicy = (state: BattleState, cards: ReadonlyMap<string, CardDefinition>, config: RulesConfig) => Intent;

export interface BalanceOptions {
  catalog: BalanceCatalog;
  /** Test-only policy override; balance runs always play `chooseEnemyIntent`. */
  policy?: BalancePolicy;
  /** Rules every matchup plays under (initiative die, AI profiles, Vulnerable percentage); a matchup's own `comboScope` and `opening` override its base. The CLI passes the game's settings. */
  rules?: RulesConfig;
}

/**
 * Plays seeded AI-vs-AI battles headlessly and reports who wins, how often, and how confident we can be.
 * Pure and synchronous: the same request and content always give a deep-equal report.
 */
export function runBalance(request: BalanceRequest, options: BalanceOptions): BalanceReport {
  const cards = new Map(options.catalog.cards.map(card => [card.id, card]));
  const policy = options.policy ?? chooseEnemyIntent;
  const matchups = request.matchups.map(matchup => {
    const totals = emptyTotals(matchup);
    const config: RulesConfig = {
      ...options.rules,
      ...(matchup.comboScope === undefined ? {} : { comboScope: matchup.comboScope }),
      ...(matchup.opening === undefined ? {} : { opening: matchup.opening })
    };
    for (let seed = request.seeds.from; seed < request.seeds.from + request.seeds.count; seed++) {
      for (const swapped of [false, true]) {
        const specs = matchupSpecs(matchup, swapped, options.catalog);
        addOutcome(totals, playBattle(specs, seed, options.catalog, cards, config, request.turnCap, policy), cards);
      }
    }
    return deriveMatchup(matchup.name, defaultComboScope(config), openingOf(config), sortTree(totals));
  });
  return { request: structuredClone(request), matchups };
}

/**
 * Merges reports of the same matchups over adjacent seed ranges, in seed order, into the report a single run
 * over the combined range gives.
 */
export function mergeBalanceReports(reports: readonly BalanceReport[]): BalanceReport {
  if (reports.length === 0) throw new Error('Nothing to merge');
  const sorted = [...reports].sort((a, b) => a.request.seeds.from - b.request.seeds.from);
  const first = sorted[0]!;
  let next = first.request.seeds.from;
  for (const report of sorted) {
    if (JSON.stringify(report.request.matchups) !== JSON.stringify(first.request.matchups) || report.request.turnCap !== first.request.turnCap) {
      throw new Error('Only reports of the same matchups and turn cap merge');
    }
    if (report.request.seeds.from !== next) throw new Error(`Seed ranges must be adjacent and disjoint: expected a range from ${next}`);
    next += report.request.seeds.count;
  }
  const request: BalanceRequest = { ...structuredClone(first.request), seeds: { from: first.request.seeds.from, count: next - first.request.seeds.from } };
  const matchups = first.matchups.map((matchup, index) =>
    deriveMatchup(matchup.name, matchup.comboScope, openingOf(matchup), sorted.map(report => report.matchups[index]!.totals).reduce(addTrees)));
  return { request, matchups };
}

/** The Wilson score interval at 95% confidence for `successes` out of `trials`; [0, 1] when there are none. */
export function wilsonInterval(successes: number, trials: number): [number, number] {
  if (trials === 0) return [0, 1];
  const z = 1.959963984540054;
  const p = successes / trials;
  const denominator = 1 + (z * z) / trials;
  const centre = (p + (z * z) / (2 * trials)) / denominator;
  const half = (z * Math.sqrt((p * (1 - p)) / trials + (z * z) / (4 * trials * trials))) / denominator;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

/**
 * The combatant specs a balance battle is built from, in seat order: the matchup's order, or with the teams' seats
 * swapped. Initiative, not seat order, decides who acts; the swap changes which seat rolls first from the RNG. The
 * battle itself is `createBattleFromSpecs(specs, seed, decks)`.
 */
export function matchupSpecs(matchup: BalanceMatchup, swapped: boolean, catalog: BalanceCatalog): CombatantSpec[] {
  return (swapped ? swapTeams(matchup.seats) : matchup.seats).map((seat, index) => specFor(seat, index, catalog));
}

/** The same seats with the teams' order reversed; each team keeps its seats' order. */
function swapTeams(seats: readonly BalanceSeat[]): BalanceSeat[] {
  const teams = [...new Set(seats.map(seat => seat.team))].reverse();
  return teams.flatMap(team => seats.filter(seat => seat.team === team));
}

function specFor(seat: BalanceSeat, index: number, catalog: BalanceCatalog): CombatantSpec {
  const klass = catalog.classes.get(seat.classId);
  if (!klass) throw new Error(`Balance seat ${index} references unknown class: ${seat.classId}`);
  const identity = { id: `seat-${index}`, name: klass.name, team: seat.team, controller: 'ai' as const, aiProfile: seat.aiProfile };
  return combatantSpecFor(identity, seat.classId, klass, seat.deckId);
}

/** A played battle's record: the metrics are folded from its initial state and event stream only. */
interface BattleRecord { initial: BattleState; events: BattleEvent[]; rounds: number }
type BattleOutcome =
  | ({ kind: 'ended'; winnerTeam: number } & BattleRecord)
  | ({ kind: 'turnCap' } & BattleRecord)
  | { kind: 'rejected' }
  | { kind: 'stalled' };

/** More intents than this in one turn means the AI is looping, not playing: the battle is stopped as a stall. */
const MAX_INTENTS_PER_TURN = 500;

/**
 * Plays one battle to its end or the turn cap. The session's `playAiTurn` would play an all-AI battle through
 * in one call, so the run steps through intents itself, checking the cap between them.
 */
function playBattle(specs: readonly CombatantSpec[], seed: number, catalog: BalanceCatalog, cards: ReadonlyMap<string, CardDefinition>, config: RulesConfig, turnCap: number, policy: BalancePolicy): BattleOutcome {
  const initial = createBattleFromSpecs(specs, seed, catalog.decks, config);
  const session = new BattleSession(initial, cards, config);
  const events: BattleEvent[] = [...session.openingEvents];
  let turn = '', intentsThisTurn = 0;
  for (;;) {
    const state = session.state;
    if (state.phase === 'BATTLE_OVER') return { kind: 'ended', winnerTeam: state.winnerTeam!, rounds: state.turnNumber, initial, events };
    if (state.turnNumber > turnCap) return { kind: 'turnCap', rounds: turnCap, initial, events };
    const thisTurn = `${state.turnNumber}:${state.activeIndex}`;
    if (thisTurn !== turn) { turn = thisTurn; intentsThisTurn = 0; }
    if (++intentsThisTurn > MAX_INTENTS_PER_TURN) return { kind: 'stalled' };
    const result = session.submitIntent(state.activeIndex, policy(state, cards, config));
    if (result.rejection !== undefined) return { kind: 'rejected' };
    events.push(...result.events);
  }
}

function emptyTotals(matchup: BalanceMatchup): MatchupTotals {
  const teams = Object.fromEntries([...new Set(matchup.seats.map(seat => seat.team))].sort((a, b) => a - b).map(team => [team, 0]));
  return {
    games: 0, teamWins: { ...teams }, wipeDraws: 0, turnCapDraws: 0, movedFirst: { ...teams }, firstMoverWins: 0, roundsSum: 0, roundsSquaredSum: 0, rejections: 0, stalls: 0,
    perClass: {}, perCard: {}, perCardRolls: {},
    combo: { staged: 0, combosFired: 0, selfCombos: 0, expired: 0, unpairedPlayed: 0, fizzled: 0 },
    waste: { turns: 0, energyUnspent: 0, cardsDiscarded: 0 }
  };
}

function addOutcome(totals: MatchupTotals, outcome: BattleOutcome, cards: ReadonlyMap<string, CardDefinition>): void {
  if (outcome.kind === 'rejected') { totals.rejections++; return; }
  if (outcome.kind === 'stalled') { totals.stalls++; return; }
  foldMetrics(totals, outcome, outcome.kind === 'ended' ? outcome.winnerTeam : null, cards);
  // The team of round 1's first entry: the opening, not the seat order, decides who acts first.
  const firstMover = outcome.initial.combatants[outcome.initial.activeIndex]!.team;
  totals.games++;
  totals.movedFirst[firstMover]!++;
  totals.roundsSum += outcome.rounds;
  totals.roundsSquaredSum += outcome.rounds * outcome.rounds;
  if (outcome.kind === 'turnCap') totals.turnCapDraws++;
  else if (outcome.winnerTeam === -1) totals.wipeDraws++;
  else {
    totals.teamWins[outcome.winnerTeam]!++;
    if (outcome.winnerTeam === firstMover) totals.firstMoverWins++;
  }
}

/**
 * Folds one battle's metrics into the totals from its initial state and event stream: damage and block from
 * DamageDealt, traits from TraitTriggered, draws from the opening hands and CardsDrawn, plays and energy spent from CardPlayed, turns from
 * TurnStarted, discards from HandDiscarded, and combo outcomes from the slot events.
 */
function foldMetrics(totals: MatchupTotals, record: BattleRecord, winnerTeam: number | null, cards: ReadonlyMap<string, CardDefinition>): void {
  const { initial } = record;
  const combatants = initial.combatants;
  const classTotals = (index: number): ClassTotals =>
    (totals.perClass[combatants[index]!.classId] ??= { damage: 0, blockAbsorbed: 0, poison: 0, hpLoss: 0, traitTriggers: 0, traitAmount: 0, seatRounds: 0 });
  const cardTotals = (cardId: string): CardTotals =>
    (totals.perCard[cardId] ??= { drawn: 0, playedAction: 0, playedStage: 0, turnSum: 0, playedGames: 0, playedWins: 0 });
  combatants.forEach((combatant, index) => {
    classTotals(index).seatRounds += record.rounds;
    for (const cardId of combatant.hand) cardTotals(cardId).drawn++;
  });
  const alive = combatants.map(combatant => combatant.alive);
  const playedByTeam = new Map<number, Set<string>>();
  const rolled: Array<{ totals: RollTotals; team: number; success: boolean }> = [];
  let round = initial.turnNumber, active = -1, spent = 0, stagePlays = 0;
  let previous: BattleEvent | undefined;
  for (const event of record.events) {
    switch (event.type) {
      case 'TurnStarted':
        if (active >= 0) {
          totals.waste.turns++;
          totals.waste.energyUnspent += Math.max(combatants[active]!.maxEnergy - spent, 0);
        }
        active = event.activeIndex; round = event.turnNumber; spent = 0;
        break;
      case 'CardPlayed': {
        const card = cards.get(event.cardId)!;
        spent += card.actionCost;
        const played = cardTotals(event.cardId);
        if (event.row === 'action') played.playedAction++;
        else { played.playedStage++; stagePlays++; }
        played.turnSum += round;
        const team = combatants[event.combatantIndex]!.team;
        if (!playedByTeam.has(team)) playedByTeam.set(team, new Set());
        playedByTeam.get(team)!.add(event.cardId);
        break;
      }
      case 'CardsDrawn':
        for (const cardId of event.cardIds ?? []) cardTotals(cardId).drawn++;
        break;
      case 'HandDiscarded':
        totals.waste.cardsDiscarded += event.cardIds.length;
        break;
      case 'DamageDealt':
        switch (event.cause) {
          case 'damage':
            classTotals(event.sourceIndex).damage += event.amount + event.blocked;
            classTotals(event.targetIndex).blockAbsorbed += event.blocked;
            break;
          case 'poison': classTotals(event.targetIndex).poison += event.amount; break;
          // HP loss is self-inflicted and never counts as damage dealt.
          case 'hpLoss': classTotals(event.targetIndex).hpLoss += event.amount; break;
        }
        break;
      case 'ComboExpired': {
        // A stage replacing a held slot expires it straight after the CardPlayed, without playing its action.
        const replaced = previous?.type === 'CardPlayed' && previous.row === 'stage' && previous.combatantIndex === event.ownerIndex;
        if (replaced) break;
        totals.combo.expired++;
        if (alive[event.ownerIndex]) totals.combo.unpairedPlayed++;
        break;
      }
      case 'ComboFizzled': totals.combo.fizzled++; break;
      case 'ComboFired':
        totals.combo.combosFired++;
        if (event.ownerIndex === event.pairedIndex) totals.combo.selfCombos++;
        break;
      case 'DieRolled': {
        const byDie = (totals.perCardRolls[event.cardId] ??= {});
        const die = (byDie[dieKey(event.sides, event.hitsOn)] ??= { rolls: 0, hits: 0, hitWins: 0, missWins: 0 });
        die.rolls++;
        if (event.success) die.hits++;
        rolled.push({ totals: die, team: combatants[event.combatantIndex]!.team, success: event.success });
        break;
      }
      case 'TraitTriggered':
        classTotals(event.combatantIndex).traitTriggers++;
        classTotals(event.combatantIndex).traitAmount += event.amount;
        break;
      case 'ActorDied': alive[event.combatantIndex] = false; break;
      case 'BlockGained': case 'BattleEnded': break;
    }
    previous = event;
  }
  // Every pairing is one stage play; the rest staged a slot.
  totals.combo.staged += stagePlays - record.events.filter(event => event.type === 'ComboFired').length;
  for (const [team, cardIds] of playedByTeam) {
    for (const cardId of cardIds) {
      cardTotals(cardId).playedGames++;
      if (winnerTeam === team) cardTotals(cardId).playedWins++;
    }
  }
  for (const roll of rolled) {
    if (roll.team !== winnerTeam) continue;
    if (roll.success) roll.totals.hitWins++;
    else roll.totals.missWins++;
  }
}

/** The key a die is tallied under: `"d6/4+"` for a d6 hitting on 4+. */
function dieKey(sides: number, hitsOn: number): string {
  return `d${sides}/${hitsOn}+`;
}

/** Adds two trees of counts leaf by leaf; the result's keys are sorted at every level. */
function addTrees<T>(a: T, b: T): T {
  if (typeof a === 'number') return (a + (b as number)) as T;
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort(compareKeys);
  return Object.fromEntries(keys.map(key =>
    [key, !(key in left) ? sortTree(right[key]) : !(key in right) ? sortTree(left[key]) : addTrees(left[key], right[key])])) as T;
}

/** A copy of a tree of counts with its keys sorted at every level, so equal totals serialise identically. */
function sortTree<T>(tree: T): T {
  if (typeof tree !== 'object' || tree === null) return tree;
  const record = tree as Record<string, unknown>;
  return Object.fromEntries(Object.keys(record).sort(compareKeys).map(key => [key, sortTree(record[key])])) as T;
}

/** Numeric keys in numeric order, others after them in code-unit order. */
function compareKeys(a: string, b: string): number {
  const numeric = Number(a) - Number(b);
  return Number.isNaN(numeric) ? (a < b ? -1 : a > b ? 1 : 0) : numeric;
}

/** A config's or report's opening; absent (as in reports from before openings) means a plain initiative roll. */
function openingOf(source: { opening?: BattleOpening | undefined }): BattleOpening {
  return structuredClone(source.opening ?? { kind: 'initiative' });
}

function deriveMatchup(name: string, comboScope: ComboScope, opening: BattleOpening, totals: MatchupTotals): MatchupReport {
  const decisive = totals.games - totals.wipeDraws - totals.turnCapDraws;
  const mean = totals.games === 0 ? 0 : totals.roundsSum / totals.games;
  const variance = totals.games === 0 ? 0 : Math.max(0, totals.roundsSquaredSum / totals.games - mean * mean);
  return {
    name,
    games: totals.games,
    teamWins: { ...totals.teamWins },
    draws: { wipe: totals.wipeDraws, turnCap: totals.turnCapDraws },
    winRateCI: Object.fromEntries(Object.entries(totals.teamWins).map(([team, wins]) => [team, wilsonInterval(wins, totals.games)])),
    movedFirst: { ...totals.movedFirst },
    firstMoverWinRate: decisive === 0 ? null : totals.firstMoverWins / decisive,
    rounds: { mean, sd: Math.sqrt(variance) },
    perClass: Object.fromEntries(Object.entries(totals.perClass).map(([classId, t]) => [classId, {
      damagePerRound: ratio(t.damage, t.seatRounds), blockAbsorbedPerRound: ratio(t.blockAbsorbed, t.seatRounds), poisonPerRound: ratio(t.poison, t.seatRounds),
      hpLossPerRound: ratio(t.hpLoss, t.seatRounds), traitAmountPerRound: ratio(t.traitAmount, t.seatRounds)
    }])),
    perCard: Object.fromEntries(Object.entries(totals.perCard).map(([cardId, t]) => [cardId, {
      playRate: { action: ratio(t.playedAction, t.drawn), stage: ratio(t.playedStage, t.drawn) },
      meanTurnPlayed: t.playedAction + t.playedStage === 0 ? null : t.turnSum / (t.playedAction + t.playedStage),
      playedWinRate: t.playedGames === 0 ? null : t.playedWins / t.playedGames
    }])),
    perCardRolls: Object.fromEntries(Object.entries(totals.perCardRolls).map(([cardId, byDie]) => [cardId,
      Object.fromEntries(Object.entries(byDie).map(([die, t]) => [die, deriveRolls(die, t)]))])),
    combo: { ...totals.combo },
    comboScope,
    opening,
    waste: { energyUnspentPerTurn: ratio(totals.waste.energyUnspent, totals.waste.turns), cardsDiscardedPerTurn: ratio(totals.waste.cardsDiscarded, totals.waste.turns) },
    health: { rejections: totals.rejections, turnCapHits: totals.turnCapDraws, stalls: totals.stalls },
    totals: structuredClone(totals)
  };
}

function deriveRolls(die: string, t: RollTotals): RollReport {
  const misses = t.rolls - t.hits;
  return {
    rolls: t.rolls,
    hits: t.hits,
    hitRate: ratio(t.hits, t.rolls),
    statedHitRate: statedHitRate(die),
    hitRateCI: wilsonInterval(t.hits, t.rolls),
    winRateAfterHit: t.hits === 0 ? null : t.hitWins / t.hits,
    winRateAfterMiss: misses === 0 ? null : t.missWins / misses
  };
}

/** The exact odds a die key states: `"d6/4+"` hits 3 faces in 6. */
function statedHitRate(die: string): number {
  const match = /^d(\d+)\/(\d+)\+$/.exec(die);
  if (!match) throw new Error(`Not a die key: ${die}`);
  return hitChance(Number(match[1]), Number(match[2]));
}

/** `numerator / denominator`, or 0 when there is nothing to divide by. */
function ratio(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : numerator / denominator;
}
