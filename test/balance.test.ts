import assert from 'node:assert/strict';
import { test } from 'node:test';
import { balanceSummaryMarkdown, matchupSpecs, mergeBalanceReports, runBalance, wilsonInterval, type BalanceRequest } from '../src/sim/index.js';
import { createBattleFromSpecs } from '../src/rules/battle.js';
import { createContentCatalog, loadContentCatalog } from '../src/content/catalog.js';
import { fixtureCatalog, fixtureContent } from './content-fixture.js';

/** A duelist mirror on the fixture content: short and decisive enough to run many seeds. */
const duel = (seeds: { from: number; count: number }, aiProfile = 'rules'): BalanceRequest => ({
  matchups: [{ name: 'duel mirror', seats: [{ team: 0, classId: 'duelist', aiProfile }, { team: 1, classId: 'duelist', aiProfile }] }],
  seeds, turnCap: 40
});

test('the same request gives a deep-equal report', () => {
  const request = duel({ from: 1, count: 6 });
  assert.deepEqual(runBalance(request, { catalog: fixtureCatalog }), runBalance(request, { catalog: fixtureCatalog }));
});

test('a run over N seeds equals the merge of runs over two disjoint halves', () => {
  const whole = runBalance(duel({ from: 10, count: 8 }), { catalog: fixtureCatalog });
  const merged = mergeBalanceReports([
    runBalance(duel({ from: 10, count: 3 }), { catalog: fixtureCatalog }),
    runBalance(duel({ from: 13, count: 5 }), { catalog: fixtureCatalog })
  ]);
  assert.deepEqual(merged, whole);
});

test('each seed plays twice with the seats swapped; the first mover is the team that won round 1\'s initiative', () => {
  const request = duel({ from: 0, count: 5 });
  const report = runBalance(request, { catalog: fixtureCatalog });
  const matchup = report.matchups[0]!;
  assert.equal(matchup.games, 10);
  // Re-derive each game's opener from its initial state: the round-1 winner, whichever seat it sits in.
  const expected: Record<number, number> = { 0: 0, 1: 0 };
  for (let seed = 0; seed < 5; seed++) {
    for (const swapped of [false, true]) {
      const initial = createBattleFromSpecs(matchupSpecs(request.matchups[0]!, swapped, fixtureCatalog), seed, fixtureCatalog.decks);
      expected[initial.combatants[initial.activeIndex]!.team]!++;
    }
  }
  assert.deepEqual(matchup.movedFirst, expected);
  const decided = matchup.teamWins[0]! + matchup.teamWins[1]! + matchup.draws.wipe + matchup.draws.turnCap;
  assert.equal(decided, 10, 'every game is a win or a draw');
  assert.ok(matchup.firstMoverWinRate === null || (matchup.firstMoverWinRate >= 0 && matchup.firstMoverWinRate <= 1));
  assert.ok(matchup.rounds.mean >= 1);
});

test('a team whose initiative bonus beats any d20 moves first in every game, seat swap or not', () => {
  const quick = createContentCatalog({
    ...fixtureContent,
    classes: { ...fixtureContent.classes, quick_duelist: { ...fixtureContent.classes!.duelist!, name: 'Quick duelist', initiativeBonus: 40 } }
  });
  const request: BalanceRequest = {
    matchups: [{ name: 'quick vs duelist', seats: [{ team: 0, classId: 'duelist', aiProfile: 'rules' }, { team: 1, classId: 'quick_duelist', aiProfile: 'rules' }] }],
    seeds: { from: 0, count: 5 }, turnCap: 40
  };
  const matchup = runBalance(request, { catalog: quick }).matchups[0]!;
  assert.equal(matchup.games, 10);
  assert.deepEqual(matchup.movedFirst, { 0: 0, 1: 10 });
  assert.equal(matchup.totals.firstMoverWins, matchup.teamWins[1]);
});

test('a Warden mirror under the rules profile lands within a loose band', () => {
  const request: BalanceRequest = {
    matchups: [{ name: 'warden mirror', seats: [{ team: 0, classId: 'warden', aiProfile: 'rules' }, { team: 1, classId: 'warden', aiProfile: 'rules' }] }],
    seeds: { from: 0, count: 30 }, turnCap: 60
  };
  const matchup = runBalance(request, { catalog: loadContentCatalog() }).matchups[0]!;
  assert.equal(matchup.health.rejections, 0);
  const rate = matchup.teamWins[0]! / matchup.games;
  assert.ok(rate >= 0.25 && rate <= 0.75, `team 0 won ${rate} of a mirror`);
});

test('a matchup that can never end is stopped by the turn cap and counted as turn-cap draws', () => {
  const walls = createContentCatalog({
    ...fixtureContent,
    decks: { ...fixtureContent.decks, walls: { name: 'Walls', description: 'Only block.', cards: ['defend', 'defend', 'defend'] } },
    classes: { ...fixtureContent.classes, wall: { name: 'Wall', description: 'Never hits.', classType: 'both', maxHp: 20, energy: 3, handDraw: 3, initiativeBonus: 0, defaultDeck: 'walls' } }
  });
  const request: BalanceRequest = {
    matchups: [{ name: 'walls', seats: [{ team: 0, classId: 'wall', aiProfile: 'rules' }, { team: 1, classId: 'wall', aiProfile: 'rules' }] }],
    seeds: { from: 0, count: 3 }, turnCap: 12
  };
  const matchup = runBalance(request, { catalog: walls }).matchups[0]!;
  assert.deepEqual(matchup.draws, { wipe: 0, turnCap: 6 });
  assert.equal(matchup.health.turnCapHits, 6);
  assert.deepEqual(matchup.teamWins, { 0: 0, 1: 0 });
  assert.equal(matchup.rounds.mean, 12);
  assert.equal(matchup.rounds.sd, 0);
});

test('Wilson 95% intervals match known reference values', () => {
  const close = (actual: readonly [number, number], expected: readonly [number, number]) =>
    assert.ok(Math.abs(actual[0] - expected[0]) < 1e-4 && Math.abs(actual[1] - expected[1]) < 1e-4, `${actual} vs ${expected}`);
  close(wilsonInterval(50, 100), [0.4038, 0.5962]);
  close(wilsonInterval(0, 10), [0, 0.2775]);
  close(wilsonInterval(10, 10), [0.7225, 1]);
  close(wilsonInterval(81, 263), [0.2553, 0.3662]);
  assert.deepEqual(wilsonInterval(0, 0), [0, 1]);
});

test('a rejected AI intent is recorded in health and dropped from win rates without aborting the run', () => {
  const request = duel({ from: 0, count: 2 });
  let calls = 0;
  // The run's very first decision names a card that doesn't exist; every other decision ends the turn.
  const report = runBalance(request, {
    catalog: fixtureCatalog,
    policy: () => (calls++ === 0 ? { kind: 'PLAY_CARD', cardIndex: 99, row: 'action' } : { kind: 'END_TURN' })
  });
  const matchup = report.matchups[0]!;
  assert.equal(matchup.health.rejections, 1);
  assert.equal(matchup.games, 3, 'the rejected battle is dropped and the run carries on');
});

// --- Metrics ---

test('the report carries per-class, per-card, combo and waste metrics for each matchup', () => {
  const matchup = runBalance(duel({ from: 0, count: 4 }), { catalog: fixtureCatalog }).matchups[0]!;
  const duelist = matchup.perClass.duelist!;
  assert.ok(duelist.damagePerRound > 0, 'duelists deal damage');
  assert.ok(duelist.blockAbsorbedPerRound > 0, 'defend absorbs some of it');
  assert.equal(duelist.poisonPerRound, 0, 'nobody in the fixture deck poisons');
  const attack = matchup.perCard.attack!;
  assert.ok(attack.playRate.action > 0 && attack.playRate.action <= 1);
  assert.equal(attack.playRate.stage, 0, 'attack has no combo version to stage');
  assert.ok(attack.meanTurnPlayed! >= 1);
  assert.ok(attack.playedWinRate !== null && attack.playedWinRate >= 0 && attack.playedWinRate <= 1);
  assert.ok(matchup.perCard.ember!.playRate.stage > 0, 'the rules profile stages ember');
  assert.ok(matchup.combo.staged > 0 && matchup.combo.expired > 0, 'staged embers expire unpaired in a duel');
  assert.equal(matchup.combo.combosFired, 0, 'a lone duelist has no partner under team scope');
  assert.equal(matchup.comboScope, 'team');
  assert.ok(matchup.waste.cardsDiscardedPerTurn >= 0 && matchup.waste.energyUnspentPerTurn >= 0);
});

test('combo counters fire on a matchup built so combos fire', () => {
  const request: BalanceRequest = {
    matchups: [{ name: 'skirmishers vs wight', seats: [{ team: 0, classId: 'skirmisher', aiProfile: 'rules' }, { team: 0, classId: 'skirmisher', aiProfile: 'rules' }, { team: 1, classId: 'wight', aiProfile: 'rules' }] }],
    seeds: { from: 0, count: 6 }, turnCap: 40
  };
  const { combo } = runBalance(request, { catalog: fixtureCatalog }).matchups[0]!;
  assert.ok(combo.combosFired > 0, `combos fired: ${JSON.stringify(combo)}`);
  assert.ok(combo.staged > 0);
});

test('two decks that differ by one card compare on the same seeds', () => {
  const swapped = createContentCatalog({
    ...fixtureContent,
    decks: { ...fixtureContent.decks, heavy_skirmish: { name: 'Heavy skirmish', description: 'shared_skirmish with fire_strike for ember.', cards: ['attack', 'attack', 'defend', 'defend', 'fire_strike', 'fire_strike'] } }
  });
  const seats = (deckId: string) => [{ team: 0, classId: 'duelist', deckId, aiProfile: 'planner' }, { team: 1, classId: 'duelist', aiProfile: 'planner' }];
  const report = runBalance({
    matchups: [{ name: 'base', seats: seats('shared_skirmish') }, { name: 'swap ember for fire_strike', seats: seats('heavy_skirmish') }],
    seeds: { from: 0, count: 10 }, turnCap: 40
  }, { catalog: swapped });
  const [base, swap] = report.matchups as [typeof report.matchups[0], typeof report.matchups[0]];
  assert.equal(base.games, swap.games, 'the same seeds');
  assert.ok(swap.totals.perCard.ember!.drawn < base.totals.perCard.ember!.drawn, 'one seat no longer draws ember');
  assert.ok(swap.totals.perCard.fire_strike!.drawn > base.totals.perCard.fire_strike!.drawn, 'and draws a second fire_strike');
  assert.ok(swap.perCard.fire_strike!.playRate.action > 0);
});

/** A bleeder, whose only card deals 3 then costs it 1 HP, against a wall that blocks every hit: only the bleeder takes HP loss. */
const bleedRun = () => {
  const catalog = createContentCatalog({
    ...fixtureContent,
    cards: [...fixtureContent.cards, { id: 'bleed', name: 'Bleed', colour: 'red', actionCost: 1, tags: ['melee'], action: [{ kind: 'damage', amount: 3 }, { kind: 'loseHp', amount: 1 }] }],
    decks: { ...fixtureContent.decks, bleed: { name: 'Bleed', description: 'Hurts itself to hit.', cards: ['bleed', 'bleed', 'bleed'] }, walls: { name: 'Walls', description: 'Only block.', cards: ['defend', 'defend', 'defend'] } },
    classes: {
      ...fixtureContent.classes,
      bleeder: { name: 'Bleeder', description: 'Pays in blood.', classType: 'both', maxHp: 30, energy: 2, handDraw: 3, initiativeBonus: 0, defaultDeck: 'bleed' },
      wall: { name: 'Wall', description: 'Never hits.', classType: 'both', maxHp: 20, energy: 3, handDraw: 3, initiativeBonus: 0, defaultDeck: 'walls' }
    }
  });
  return runBalance({
    matchups: [{ name: 'bleeder vs wall', seats: [{ team: 0, classId: 'bleeder', aiProfile: 'rules' }, { team: 1, classId: 'wall', aiProfile: 'rules' }] }],
    seeds: { from: 0, count: 3 }, turnCap: 20
  }, { catalog });
};

test('HP loss is counted as HP loss taken, never as damage dealt or poison', () => {
  const matchup = bleedRun().matchups[0]!;
  const plays = matchup.totals.perCard.bleed!.playedAction;
  assert.ok(plays > 0, 'the bleeder plays bleed');
  const bleeder = matchup.totals.perClass.bleeder!;
  assert.equal(bleeder.hpLoss, plays, 'each bleed costs 1 HP');
  assert.equal(bleeder.damage, 3 * plays, 'only the card damage counts as dealt');
  assert.equal(bleeder.poison, 0);
  assert.equal(matchup.totals.perClass.wall!.hpLoss, 0);
  assert.equal(matchup.perClass.bleeder!.hpLossPerRound, bleeder.hpLoss / bleeder.seatRounds);
});

test('the class table gains an HP loss column only when some class took HP loss', () => {
  const withLoss = balanceSummaryMarkdown(bleedRun());
  assert.match(withLoss, /\| Class \| Damage dealt \/ round \| Block absorbed \/ round \| Poison taken \/ round \| HP loss taken \/ round \|/);
  assert.match(withLoss, /\| bleeder \| [\d.]+ \| [\d.]+ \| 0\.00 \| [1-9][\d.]* \|/);
  assert.match(withLoss, /\| wall \| [\d.]+ \| [\d.]+ \| 0\.00 \| 0\.00 \|/);
  const without = balanceSummaryMarkdown(runBalance(duel({ from: 0, count: 2 }), { catalog: fixtureCatalog }));
  assert.doesNotMatch(without, /HP loss/);
  assert.match(without, /\| Class \| Damage dealt \/ round \| Block absorbed \/ round \| Poison taken \/ round \|\n/);
});

test('a battle stuck inside one turn is stopped, recorded as a stall and dropped, rather than hanging the run', () => {
  // A policy that never ends its turn and plays nothing affordable would loop forever on a zero-cost card.
  const loops = createContentCatalog({
    ...fixtureContent,
    cards: [...fixtureContent.cards, { id: 'shuffle', name: 'Shuffle', colour: 'blue', actionCost: 0, action: [{ kind: 'draw', amount: 1 }] }],
    decks: { ...fixtureContent.decks, loop: { name: 'Loop', description: 'Draws itself back.', cards: ['shuffle'] } },
    classes: { ...fixtureContent.classes, looper: { name: 'Looper', description: 'Never stops.', classType: 'both', maxHp: 20, energy: 3, handDraw: 1, initiativeBonus: 0, defaultDeck: 'loop' } }
  });
  const request: BalanceRequest = {
    matchups: [{ name: 'loop', seats: [{ team: 0, classId: 'looper', aiProfile: 'rules' }, { team: 1, classId: 'looper', aiProfile: 'rules' }] }],
    seeds: { from: 0, count: 1 }, turnCap: 10
  };
  const matchup = runBalance(request, { catalog: loops }).matchups[0]!;
  assert.equal(matchup.health.stalls, 2);
  assert.equal(matchup.games, 0);
});

// --- Roll metrics ---

/**
 * A gambler, whose only card rolls `sides`/`hitsOn` to deal `hit` damage, against a wall that blocks and never hits.
 * With a killing hit the gambler wins every game on its first hit; with a feeble one every game is a turn-cap draw.
 */
const gambleCatalog = ({ sides = 6, hitsOn = 4, hit = 50 } = {}) => createContentCatalog({
  ...fixtureContent,
  cards: [...fixtureContent.cards, { id: 'gamble', name: 'Gamble', colour: 'red', actionCost: 1, tags: ['melee'], action: [{ kind: 'roll', sides, hitsOn, success: [{ kind: 'damage', amount: hit }] }] }],
  decks: { ...fixtureContent.decks, gamble: { name: 'Gamble', description: 'All or nothing.', cards: ['gamble', 'gamble', 'gamble'] }, walls: { name: 'Walls', description: 'Only block.', cards: ['defend', 'defend', 'defend'] } },
  classes: {
    ...fixtureContent.classes,
    gambler: { name: 'Gambler', description: 'Trusts the dice.', classType: 'both', maxHp: 30, energy: 2, handDraw: 3, initiativeBonus: 0, defaultDeck: 'gamble' },
    wall: { name: 'Wall', description: 'Never hits.', classType: 'both', maxHp: 20, energy: 3, handDraw: 3, initiativeBonus: 0, defaultDeck: 'walls' }
  }
});
const gambleRequest = (seeds: { from: number; count: number }, turnCap = 30): BalanceRequest => ({
  matchups: [{ name: 'gambler vs wall', seats: [{ team: 0, classId: 'gambler', aiProfile: 'rules' }, { team: 1, classId: 'wall', aiProfile: 'rules' }] }],
  seeds, turnCap
});

test('rolls fold per card and die, and each roll counts toward the win rate after its outcome when its team won', () => {
  const matchup = runBalance(gambleRequest({ from: 0, count: 5 }), { catalog: gambleCatalog() }).matchups[0]!;
  assert.equal(matchup.teamWins[0], 10, 'a killing hit wins every game');
  assert.deepEqual(Object.keys(matchup.totals.perCardRolls), ['gamble'], 'only cards that rolled appear');
  const die = matchup.totals.perCardRolls.gamble!['d6/4+']!;
  assert.equal(die.rolls, matchup.totals.perCard.gamble!.playedAction, 'every play rolls once');
  assert.equal(die.hits, 10, 'the first hit of each game kills');
  assert.deepEqual(die, { rolls: die.rolls, hits: 10, hitWins: 10, missWins: die.rolls - 10 });
});

test('rolls in a drawn game count toward neither win rate', () => {
  const matchup = runBalance(gambleRequest({ from: 0, count: 3 }, 8), { catalog: gambleCatalog({ hit: 1 }) }).matchups[0]!;
  assert.equal(matchup.draws.turnCap, 6);
  const die = matchup.totals.perCardRolls.gamble!['d6/4+']!;
  assert.ok(die.rolls > 0 && die.hits > 0 && die.hits < die.rolls);
  assert.equal(die.hitWins, 0);
  assert.equal(die.missWins, 0);
});

test('a matchup that makes no rolls has no roll totals', () => {
  const matchup = runBalance(duel({ from: 0, count: 2 }), { catalog: fixtureCatalog }).matchups[0]!;
  assert.deepEqual(matchup.totals.perCardRolls, {});
  assert.deepEqual(matchup.perCardRolls, {});
});

test('the report gives each card and die its hit rate against the stated odds, a Wilson interval and the win rate after each outcome', () => {
  const won = runBalance(gambleRequest({ from: 0, count: 5 }), { catalog: gambleCatalog({ sides: 20, hitsOn: 15 }) }).matchups[0]!;
  const totals = won.totals.perCardRolls.gamble!['d20/15+']!;
  assert.deepEqual(won.perCardRolls.gamble!['d20/15+'], {
    rolls: totals.rolls, hits: 10,
    hitRate: 10 / totals.rolls,
    statedHitRate: 0.3,
    hitRateCI: wilsonInterval(10, totals.rolls),
    winRateAfterHit: 1,
    winRateAfterMiss: 1
  });
  const drawn = runBalance(gambleRequest({ from: 0, count: 3 }, 8), { catalog: gambleCatalog({ hit: 1 }) }).matchups[0]!;
  const die = drawn.perCardRolls.gamble!['d6/4+']!;
  assert.equal(die.statedHitRate, 0.5);
  assert.equal(die.winRateAfterHit, 0, 'draws count as not won');
  assert.equal(die.winRateAfterMiss, 0);
});

test('roll totals merge exactly across seed ranges', () => {
  const catalog = gambleCatalog({ hit: 12 });
  const whole = runBalance(gambleRequest({ from: 20, count: 7 }), { catalog });
  const merged = mergeBalanceReports([runBalance(gambleRequest({ from: 20, count: 4 }), { catalog }), runBalance(gambleRequest({ from: 24, count: 3 }), { catalog })]);
  assert.ok(whole.matchups[0]!.totals.perCardRolls.gamble!['d6/4+']!.rolls > 0);
  assert.deepEqual(merged, whole);
});

test('a card whose die changed between merged runs shows as two die rows, never blended', () => {
  const d6 = runBalance(gambleRequest({ from: 0, count: 3 }), { catalog: gambleCatalog() });
  const d10 = runBalance(gambleRequest({ from: 3, count: 3 }), { catalog: gambleCatalog({ sides: 10, hitsOn: 8 }) });
  const merged = mergeBalanceReports([d10, d6]).matchups[0]!;
  assert.deepEqual(merged.totals.perCardRolls.gamble, {
    'd10/8+': d10.matchups[0]!.totals.perCardRolls.gamble!['d10/8+'],
    'd6/4+': d6.matchups[0]!.totals.perCardRolls.gamble!['d6/4+']
  });
  assert.deepEqual(merged.perCardRolls.gamble!['d10/8+'], d10.matchups[0]!.perCardRolls.gamble!['d10/8+']);
  assert.equal(merged.perCardRolls.gamble!['d10/8+']!.statedHitRate, 0.3);
  assert.equal(merged.perCardRolls.gamble!['d6/4+']!.statedHitRate, 0.5);
});

test('the summary gains a Rolls table after the card table only when the matchup made rolls', () => {
  const report = runBalance(gambleRequest({ from: 0, count: 5 }), { catalog: gambleCatalog({ sides: 20, hitsOn: 15 }) });
  const rolls = report.matchups[0]!.perCardRolls.gamble!['d20/15+']!;
  const summary = balanceSummaryMarkdown(report);
  const header = '| Card | Die | Rolls | Hit rate | Stated | 95% CI | Win rate after hit | Win rate after miss |';
  assert.ok(summary.indexOf(header) > summary.indexOf('| Card | Action plays / draw'), 'after the card table');
  assert.match(summary, /correlational/i);
  const [lo, hi] = rolls.hitRateCI;
  assert.ok(summary.includes(
    `| gamble | d20, 15+ | ${rolls.rolls} | ${(rolls.hitRate * 100).toFixed(1)}% | 30.0% | ${(lo * 100).toFixed(1)}–${(hi * 100).toFixed(1)}% | 100.0% | 100.0% |`
  ), summary);
  assert.doesNotMatch(balanceSummaryMarkdown(runBalance(duel({ from: 0, count: 2 }), { catalog: fixtureCatalog })), /Rolls|Die/);
});

test('a run plays under the rules it is given: the initiative die reaches the policy and the opening roll', () => {
  const seen = new Set<number | undefined>();
  const request = duel({ from: 0, count: 3 });
  const report = runBalance(request, { catalog: fixtureCatalog, rules: { initiativeDie: 4 }, policy: (_state, _cards, config) => { seen.add(config.initiativeDie); return { kind: 'END_TURN' }; } });
  assert.deepEqual([...seen], [4]);
  assert.ok(report.matchups[0]!.games > 0);
  // Round 1's first mover comes from a d4 under this config, so it differs from a d20 run for at least one seed.
  const d4 = runBalance(request, { catalog: fixtureCatalog, rules: { initiativeDie: 4 } });
  const d20 = runBalance(request, { catalog: fixtureCatalog });
  assert.notDeepEqual(d4.matchups[0]!.totals, d20.matchups[0]!.totals);
});

test('a run carries the Vulnerable percentage it is given to every battle', () => {
  const seen = new Set<number | undefined>();
  runBalance(duel({ from: 0, count: 2 }), { catalog: fixtureCatalog, rules: { vulnerablePercentPerStack: 40 }, policy: (_state, _cards, config) => { seen.add(config.vulnerablePercentPerStack); return { kind: 'END_TURN' }; } });
  assert.deepEqual([...seen], [40]);
});

/** A duelist mirror where one side opens with block and the other ignores its first hit. */
const traitRun = (seeds = { from: 0, count: 3 }) => {
  const catalog = createContentCatalog({
    ...fixtureContent,
    classes: {
      ...fixtureContent.classes,
      bulwark: { ...fixtureContent.classes!.duelist!, name: 'Bulwark', trait: { kind: 'startingBlock', amount: 7 }, traitName: 'Bulwark' },
      fireproof: { ...fixtureContent.classes!.duelist!, name: 'Fireproof', trait: { kind: 'firstDamageImmunity' }, traitName: 'Fireproof' }
    }
  });
  return runBalance({
    matchups: [{ name: 'bulwark vs fireproof', seats: [{ team: 0, classId: 'bulwark', aiProfile: 'rules' }, { team: 1, classId: 'fireproof', aiProfile: 'rules' }] }],
    seeds, turnCap: 40
  }, { catalog });
};

test('trait triggers and their amount (block granted, damage negated) are counted per class', () => {
  const matchup = traitRun().matchups[0]!;
  const bulwark = matchup.totals.perClass.bulwark!;
  assert.equal(bulwark.traitTriggers, matchup.games, 'the opening block fires once a game');
  assert.equal(bulwark.traitAmount, 7 * matchup.games);
  const fireproof = matchup.totals.perClass.fireproof!;
  assert.ok(fireproof.traitTriggers > 0 && fireproof.traitTriggers <= matchup.games, 'the immunity fires at most once a game');
  assert.ok(fireproof.traitAmount >= fireproof.traitTriggers);
  assert.equal(matchup.perClass.bulwark!.traitAmountPerRound, bulwark.traitAmount / bulwark.seatRounds);
  assert.equal(matchup.totals.perClass.duelist, undefined);
});

test('the class table gains trait columns only when some class has a trait that fired', () => {
  assert.match(balanceSummaryMarkdown(traitRun()), /\| Trait triggers \| Trait amount \/ round \|/);
  assert.doesNotMatch(balanceSummaryMarkdown(runBalance(duel({ from: 0, count: 2 }), { catalog: fixtureCatalog })), /Trait/);
});

test('trait totals merge exactly across adjacent seed ranges', () => {
  assert.deepEqual(mergeBalanceReports([traitRun({ from: 0, count: 2 }), traitRun({ from: 2, count: 2 })]), traitRun({ from: 0, count: 4 }));
});

/** The duel mirror with an opening on its matchup. */
const openedDuel = (seeds: { from: number; count: number }, opening: NonNullable<BalanceRequest['matchups'][number]['opening']>): BalanceRequest => {
  const request = duel(seeds);
  return { ...request, matchups: [{ ...request.matchups[0]!, opening }] };
};

test("a matchup's opening reaches its battles: under surprise or team first, that team moves first in every game", () => {
  for (const opening of [{ kind: 'surprise', team: 0 }, { kind: 'teamFirst', team: 1 }] as const) {
    const matchup = runBalance(openedDuel({ from: 0, count: 6 }, opening), { catalog: fixtureCatalog }).matchups[0]!;
    assert.equal(matchup.games, 12);
    assert.deepEqual(matchup.movedFirst, { 0: opening.team === 0 ? 12 : 0, 1: opening.team === 1 ? 12 : 0 }, opening.kind);
  }
});

test('the report states each matchup\'s opening, defaulting to initiative, and merging keeps it', () => {
  assert.deepEqual(runBalance(duel({ from: 0, count: 1 }), { catalog: fixtureCatalog }).matchups[0]!.opening, { kind: 'initiative' });
  const opening = { kind: 'surprise', team: 1 } as const;
  const whole = runBalance(openedDuel({ from: 4, count: 5 }, opening), { catalog: fixtureCatalog });
  assert.deepEqual(whole.matchups[0]!.opening, opening);
  const merged = mergeBalanceReports([runBalance(openedDuel({ from: 4, count: 2 }, opening), { catalog: fixtureCatalog }), runBalance(openedDuel({ from: 6, count: 3 }, opening), { catalog: fixtureCatalog })]);
  assert.deepEqual(merged, whole);
});

test('a report from before openings merges as an initiative opening', () => {
  const report = runBalance(duel({ from: 0, count: 2 }), { catalog: fixtureCatalog });
  const old = structuredClone(report);
  for (const matchup of old.matchups) delete (matchup as { opening?: unknown }).opening;
  assert.deepEqual(mergeBalanceReports([old]).matchups[0]!.opening, { kind: 'initiative' });
});

test('the summary states each matchup\'s opening beside its combo scope', () => {
  const line = (opening?: Parameters<typeof openedDuel>[1]) =>
    balanceSummaryMarkdown(runBalance(opening ? openedDuel({ from: 0, count: 1 }, opening) : duel({ from: 0, count: 1 }), { catalog: fixtureCatalog })).split('\n').find(l => l.includes('comboScope'))!;
  assert.match(line(), /opening: initiative/);
  assert.match(line({ kind: 'teamFirst', team: 0 }), /team 0 first/);
  assert.match(line({ kind: 'surprise', team: 1 }), /team 1 surprises/);
});
