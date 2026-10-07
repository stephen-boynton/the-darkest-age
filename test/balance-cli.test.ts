import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BALANCE_PRESETS, balanceSummaryMarkdown, runBalance, type BalanceRequest } from '../src/sim/index.js';
import { runBalanceInWorkers } from '../src/cli/balance-runner.js';
import { loadContentCatalog } from '../src/content/catalog.js';

test('the four presets exist, each under both the rules and planner profiles', () => {
  assert.deepEqual(Object.keys(BALANCE_PRESETS).sort(), ['chance-warden', 'coop-queen-and-spiders', 'disarm-warden', 'pve-warden-vs-queen', 'pvp-warden-mirror', 'taunt-warden']);
  for (const [name, preset] of Object.entries(BALANCE_PRESETS)) {
    const profiles = preset.matchups.map(matchup => [...new Set(matchup.seats.map(seat => seat.aiProfile))]);
    assert.deepEqual(profiles, [['rules'], ['planner']], `${name} runs once per profile`);
    assert.deepEqual(preset.matchups[0]!.seats.map(({ team, classId, deckId }) => ({ team, classId, deckId })), preset.matchups[1]!.seats.map(({ team, classId, deckId }) => ({ team, classId, deckId })));
  }
  const classes = (name: string) => BALANCE_PRESETS[name]!.matchups[0]!.seats.map(seat => `${seat.team}:${seat.classId}`);
  assert.deepEqual(classes('pvp-warden-mirror'), ['0:warden', '1:warden']);
  // The Chance deck against the standard Warden, on the mirror's seeds and turn cap: a clean A/B against it.
  assert.deepEqual(BALANCE_PRESETS['chance-warden']!.matchups[0]!.seats.map(seat => `${seat.team}:${seat.classId}:${seat.deckId ?? 'default'}`), ['0:warden:warden_chance', '1:warden:default']);
  assert.deepEqual([BALANCE_PRESETS['chance-warden']!.seeds, BALANCE_PRESETS['chance-warden']!.turnCap], [BALANCE_PRESETS['pvp-warden-mirror']!.seeds, BALANCE_PRESETS['pvp-warden-mirror']!.turnCap]);
  assert.deepEqual(classes('pve-warden-vs-queen'), ['0:warden', '1:spider_queen']);
  assert.deepEqual(classes('coop-queen-and-spiders'), ['0:warden', '0:pyrotechnik', '1:spider_queen', '1:baby_spider', '1:baby_spider']);
});

test('a run split across worker threads merges to the report of a single-threaded run', async () => {
  const request: BalanceRequest = { ...BALANCE_PRESETS['pve-warden-vs-queen']!, seeds: { from: 3, count: 5 } };
  const split = await runBalanceInWorkers(request, 3);
  assert.deepEqual(split, runBalance(request, { catalog: loadContentCatalog() }));
});

test('a pooled run reports progress in games, rising to the total, and still merges to the single-threaded report', async () => {
  const request: BalanceRequest = { ...BALANCE_PRESETS['pvp-warden-mirror']!, seeds: { from: 0, count: 6 } };
  const progress: Array<[number, number]> = [];
  const pooled = await runBalanceInWorkers(request, 2, (done, total) => progress.push([done, total]));
  // 6 seeds × 2 seat orders × 2 matchups.
  assert.ok(progress.length > 1, 'progress is reported more than once');
  assert.ok(progress.every(([, total]) => total === 24));
  assert.ok(progress.every(([done], index) => index === 0 || done > progress[index - 1]![0]), 'done only rises');
  assert.deepEqual(progress.at(-1), [24, 24]);
  assert.deepEqual(pooled, runBalance(request, { catalog: loadContentCatalog() }));
});

test('the Markdown summary shows win rates with CIs and game counts, draws separately, and flags played-win rate', () => {
  const report = runBalance({ ...BALANCE_PRESETS['pvp-warden-mirror']!, seeds: { from: 0, count: 3 } }, { catalog: loadContentCatalog() });
  const markdown = balanceSummaryMarkdown(report);
  const matchup = report.matchups[0]!;
  assert.match(markdown, new RegExp(`## ${matchup.name.replace(/[()]/g, '\\$&')}`));
  assert.match(markdown, new RegExp(`${matchup.games} games`));
  const [lo, hi] = matchup.winRateCI[0]!;
  assert.ok(markdown.includes(`${(lo * 100).toFixed(1)}–${(hi * 100).toFixed(1)}%`), 'team 0 win rate carries its 95% CI');
  assert.match(markdown, /Draws: \d+ wipe, \d+ turn cap/);
  assert.match(markdown, /correlational/i);
});
