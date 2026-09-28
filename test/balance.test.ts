import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeBalanceReports, runBalance, wilsonInterval, type BalanceRequest } from '../src/sim/index.js';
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

test('each seed plays twice with the seats swapped, so each team moves first in half the games', () => {
  const report = runBalance(duel({ from: 0, count: 5 }), { catalog: fixtureCatalog });
  const matchup = report.matchups[0]!;
  assert.equal(matchup.games, 10);
  assert.deepEqual(matchup.movedFirst, { 0: 5, 1: 5 });
  const decided = matchup.teamWins[0]! + matchup.teamWins[1]! + matchup.draws.wipe + matchup.draws.turnCap;
  assert.equal(decided, 10, 'every game is a win or a draw');
  assert.ok(matchup.firstMoverWinRate === null || (matchup.firstMoverWinRate >= 0 && matchup.firstMoverWinRate <= 1));
  assert.ok(matchup.rounds.mean >= 1);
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

test('the report carries per-class, per-card, synergy and waste metrics for each matchup', () => {
  const matchup = runBalance(duel({ from: 0, count: 4 }), { catalog: fixtureCatalog }).matchups[0]!;
  const duelist = matchup.perClass.duelist!;
  assert.ok(duelist.damagePerRound > 0, 'duelists deal damage');
  assert.ok(duelist.blockAbsorbedPerRound > 0, 'defend absorbs some of it');
  assert.equal(duelist.poisonPerRound, 0, 'nobody in the fixture deck poisons');
  const attack = matchup.perCard.attack!;
  assert.ok(attack.playRate.action > 0 && attack.playRate.action <= 1);
  assert.equal(attack.playRate.synergy, 0, 'attack has no synergy row');
  assert.ok(attack.meanTurnPlayed! >= 1);
  assert.ok(attack.playedWinRate !== null && attack.playedWinRate >= 0 && attack.playedWinRate <= 1);
  assert.ok(matchup.perCard.ember!.playRate.synergy > 0, 'the rules profile stages ember');
  assert.ok(matchup.synergy.staged > 0 && matchup.synergy.expired > 0, 'staged embers expire unpaired in a duel');
  assert.equal(matchup.synergy.combosFired, 0, 'a lone duelist has no partner under team scope');
  assert.equal(matchup.comboScope, 'team');
  assert.ok(matchup.waste.cardsDiscardedPerTurn >= 0 && matchup.waste.energyUnspentPerTurn >= 0);
});

test('synergy counters fire on a matchup built so combos fire', () => {
  const request: BalanceRequest = {
    matchups: [{ name: 'skirmishers vs wight', seats: [{ team: 0, classId: 'skirmisher', aiProfile: 'rules' }, { team: 0, classId: 'skirmisher', aiProfile: 'rules' }, { team: 1, classId: 'wight', aiProfile: 'rules' }] }],
    seeds: { from: 0, count: 6 }, turnCap: 40
  };
  const { synergy } = runBalance(request, { catalog: fixtureCatalog }).matchups[0]!;
  assert.ok(synergy.combosFired > 0, `combos fired: ${JSON.stringify(synergy)}`);
  assert.ok(synergy.staged > 0);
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

test('a battle stuck inside one turn is stopped, recorded as a stall and dropped, rather than hanging the run', () => {
  // A policy that never ends its turn and plays nothing affordable would loop forever on a zero-cost card.
  const loops = createContentCatalog({
    ...fixtureContent,
    cards: [...fixtureContent.cards, { id: 'shuffle', name: 'Shuffle', colour: 'blue', actionCost: 0, synergyCost: 0, action: [{ kind: 'draw', amount: 1 }] }],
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
