// The balance smoke run inside `verify`: a small fixed-seed run over the shipped presets under both AI
// profiles. A rules or content change that makes the AI crash, hang, submit a rejected intent or break
// determinism fails it. Fixed seeds make it deterministic, so it can't be flaky; the full statistical run
// stays on demand (`npm run balance`).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseEnemyIntent, createBattleFromSpecs } from '../src/rules/index.js';
import { BattleSession, replay } from '../src/session/index.js';
import { BALANCE_PRESETS, matchupSpecs, runBalance, type BalanceRequest } from '../src/sim/index.js';
import { loadContentCatalog } from '../src/content/catalog.js';

const catalog = loadContentCatalog();
const cards = new Map(catalog.cards.map(card => [card.id, card]));
/** About 335 fixed seeds across the five presets, each seed played by both profiles with the seats both ways round. */
const SEEDS_PER_PRESET = 67;
const smoke = (name: string): BalanceRequest => ({ ...BALANCE_PRESETS[name]!, seeds: { from: 1000, count: SEEDS_PER_PRESET } });
const reports = Object.fromEntries(Object.keys(BALANCE_PRESETS).map(name => [name, runBalance(smoke(name), { catalog })]));

test('the smoke run submits no rejected intent under either profile', () => {
  for (const report of Object.values(reports)) {
    for (const matchup of report.matchups) assert.equal(matchup.health.rejections, 0, matchup.name);
  }
});

test('every smoke battle ends or hits the turn cap: none stalls', () => {
  for (const report of Object.values(reports)) {
    for (const matchup of report.matchups) {
      assert.equal(matchup.health.stalls, 0, matchup.name);
      assert.equal(matchup.games, 2 * SEEDS_PER_PRESET, matchup.name);
      const decided = Object.values(matchup.teamWins).reduce((sum, wins) => sum + wins, 0) + matchup.draws.wipe + matchup.draws.turnCap;
      assert.equal(decided, matchup.games, matchup.name);
    }
  }
});

test('a sample of smoke battles, played as the balance run plays them, replays byte-identically from the initial state alone', () => {
  for (const name of Object.keys(BALANCE_PRESETS)) {
    for (const matchup of smoke(name).matchups) {
      for (const [seed, swapped] of [[1000, false], [1001, true]] as const) {
        const initial = () => createBattleFromSpecs(matchupSpecs(matchup, swapped, catalog), seed, catalog.decks);
        // Played the way the balance run plays it: one policy intent at a time through the session.
        const played = new BattleSession(initial(), cards);
        while (played.state.phase === 'MAIN') {
          const { rejection } = played.submitIntent(played.state.activeIndex, chooseEnemyIntent(played.state, cards));
          assert.equal(rejection, undefined);
        }
        const replayed = replay(initial(), cards, []);
        assert.equal(replayed.state.phase, 'BATTLE_OVER', `${matchup.name} seed ${seed}`);
        assert.equal(JSON.stringify(replayed.state), JSON.stringify(played.state));
        assert.equal(JSON.stringify(replay(initial(), cards, []).events), JSON.stringify(replayed.events));
      }
    }
  }
});

test('the Warden mirror falls inside a loose band under both profiles', () => {
  for (const matchup of reports['pvp-warden-mirror']!.matchups) {
    const rate = matchup.teamWins[0]! / matchup.games;
    assert.ok(rate >= 0.35 && rate <= 0.65, `${matchup.name}: team 0 won ${rate}`);
  }
});

test('the Chance deck rolls in the smoke run under both profiles', () => {
  for (const matchup of reports['chance-warden']!.matchups) {
    const rolls = Object.values(matchup.totals.perCardRolls).flatMap(Object.values).reduce((sum, die) => sum + die.rolls, 0);
    assert.ok(rolls > 0, `${matchup.name} made no rolls`);
  }
});

test('the Taunt deck plays Taunt in the smoke run under both profiles', () => {
  for (const matchup of reports['taunt-warden']!.matchups) {
    assert.ok((matchup.totals.perCard.taunt?.playedAction ?? 0) > 0, `${matchup.name} never played Taunt`);
  }
});

test('the Disarm deck plays Disarm in the smoke run under both profiles', () => {
  for (const matchup of reports['disarm-warden']!.matchups) {
    assert.ok((matchup.totals.perCard.disarm?.playedAction ?? 0) > 0, `${matchup.name} never played Disarm`);
  }
});
