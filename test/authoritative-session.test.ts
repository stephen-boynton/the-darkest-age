// Ticket 01: authoritative Session contract — per-seat allow-list view, phase-loop
// guard, and combatant-tagged intent log. Redaction and replay basics live in
// session-view.test.ts and replay.test.ts; these tests pin the remaining seams
// through externally observable results only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BattleSession, replay } from '../src/session/index.js';
import type { RecordedIntent, OwnCombatantView } from '../src/session/index.js';
import type { BattleState, CardDefinition } from '../src/rules/types.js';
import { withSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];
const cards = new Map([
  card('scout', { action: [{ kind: 'draw', amount: 2 }] }),
  card('attack', { action: [{ kind: 'damage', amount: 3 }] }),
  card('shield', { colour: 'blue', action: [{ kind: 'defend', amount: 4 }] })
]);

const combatant = (id: string, team: number, overrides: Partial<BattleState['combatants'][number]> = {}): BattleState['combatants'][number] => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: ['ember', 'defend'], hand: ['scout'], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const state = (overrides: Partial<BattleState> = {}): BattleState => withSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null, comboSlots: [],
  combatants: [combatant('a', 0), combatant('b', 1)], ...overrides
});

// --- Per-seat allow-list view ---

test('own seat exposes hand; other seats and spectator see only handCount', () => {
  const session = new BattleSession(state({ activeIndex: 0 }), cards);
  for (const viewer of [0, 1, -1]) {
    const view = session.viewForSeat(viewer);
    const own = view.combatants[0]!;
    const other = view.combatants[viewer === 0 ? 1 : 0]!;
    assert.equal(own.hand !== null, viewer === 0, 'hand only on own seat');
    assert.equal(other.hand, null, 'other seat never exposes a hand, only handCount');
    assert.equal(own.handCount, 1);
    assert.equal(other.handCount, 1);
  }
});

test('view exposes deck counts, never deck order or rng state', () => {
  const session = new BattleSession(state({ activeIndex: 1 }), cards);
  for (const viewer of [0, 1, -1]) {
    const view = session.viewForSeat(viewer);
    const json = JSON.stringify(view);
    assert.ok(!json.includes('"deck":'), 'no deck arrays');
    assert.ok(!json.includes('"rngState"'), 'no rngState');
    assert.ok(!json.includes('"deck":"'), 'no deck order');
    assert.deepEqual(view.combatants.map(c => c.deckCount), [2, 2]);
  }
});

test('view carries public combat state and combo slots for every seat', () => {
  const slot = { cardId: 'ember', ownerIndex: 1, key: 'strike' as const, stagedTurn: 1 };
  const s = state({
    activeIndex: 1,
    comboSlots: [slot],
    combatants: [
      combatant('a', 0, { hp: 12, block: 3, statuses: { burn: { amount: 2, duration: 1 } } }),
      combatant('b', 1, { defended: true, defendedLastTurn: true, exhaust: ['shield'] })
    ]
  });
  const session = new BattleSession(s, cards);
  const view = session.viewForSeat(0);
  assert.equal(view.phase, 'MAIN');
  assert.equal(view.turnNumber, 1);
  assert.equal(view.activeIndex, 1);
  assert.equal(view.winnerTeam, null);
  assert.deepEqual(view.comboSlots, [slot]);
  const a = view.combatants[0]!;
  assert.deepEqual(a.statuses, { burn: { amount: 2, duration: 1 } });
  assert.equal(a.hp, 12);
  assert.equal(a.block, 3);
  assert.equal(a.discard.length, 0);
  const b = view.combatants[1]!;
  assert.equal(b.defended, true);
  assert.equal(b.defendedLastTurn, true);
  assert.deepEqual(b.exhaust, ['shield']);
});

test('the view is a detached copy: mutating it cannot touch session state', () => {
  const session = new BattleSession(state(), cards);
  const view = session.viewForSeat(0);
  const own = view.combatants[0] as { hp: number; hand?: string[]; statuses: Record<string, unknown> };
  own.hp = -999; own.statuses.burn = { amount: 99, duration: 99 };
  view.comboSlots.push({ cardId: 'x', ownerIndex: 0, key: 'strike', stagedTurn: 1 });
  assert.equal(session.state.combatants[0]!.hp, 20);
  assert.equal(session.viewForSeat(0).combatants[0]!.statuses.burn, undefined);
  assert.deepEqual(session.viewForSeat(0).comboSlots, []);
});

test('view reflects the viewer\'s own hand only, never other hands, even for the active AI seat', () => {
  const s = state({
    activeIndex: 1,
    combatants: [combatant('a', 0), combatant('b', 1, { controller: 'ai', hand: ['attack', 'shield'] })]
  });
  const session = new BattleSession(s, cards);
  assert.equal((session.viewForSeat(0).combatants[1] as { hand: string[] | null }).hand, null);
  assert.deepEqual((session.viewForSeat(1).combatants[1] as OwnCombatantView).hand, ['attack', 'shield']);
});

// --- Phase-loop guard ---

test('a non-terminating TURN_START loop is rejected with a clear error instead of hanging', () => {
  // Force a rules seam that never leaves the automatic phases.
  const brokenResolve = (): { state: BattleState; events: [] } => ({
    state: { ...structuredClone(state()), phase: 'TURN_START' },
    events: []
  });
  const session = new BattleSession(state(), cards, {}, { resolve: brokenResolve });
  assert.throws(() => session.submitIntent(0, { kind: 'END_TURN' }), /phase loop/i);
});

// --- Intent log records the combatant ---

test('accepted human intents are logged with their combatant index; AI intents are not logged', () => {
  const s = state({ activeIndex: 0, combatants: [combatant('a', 0), combatant('b', 1, { controller: 'ai', hand: ['attack'], energy: 5 })] });
  const session = new BattleSession(s, cards);
  session.submitIntent(0, { kind: 'END_TURN' });
  session.playAiTurn();
  const log: RecordedIntent[] = session.intentLog;
  // Human intents only (SPEC.md:125): the AI is deterministic, so seed plus this log replays the battle.
  assert.deepEqual(log, [
    { combatantIndex: 0, intent: { kind: 'END_TURN' } }
  ]);
});

test("replaying the session's human intent log reproduces the live session, byte-identical", () => {
  const aiSide = (): Partial<BattleState> => ({
    combatants: [
      combatant('a', 0, { hand: ['scout'] }),
      combatant('b', 1, { controller: 'ai', hand: ['attack'], energy: 5 })
    ]
  });
  const run = (): { live: string; replayed: string } => {
    const session = new BattleSession(state(aiSide()), cards);
    const liveEvents: unknown[] = [...session.openingEvents];
    liveEvents.push(...session.submitIntent(0, { kind: 'END_TURN' }).events);
    liveEvents.push(...session.playAiTurn().events);
    liveEvents.push(...session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }).events);
    const live = JSON.stringify([liveEvents, session.state]);
    const replayed = replay(state(aiSide()), cards, session.intentLog);
    return { live, replayed: JSON.stringify([replayed.events, replayed.state]) };
  };
  const first = run();
  const second = run();
  // Replay reproduces the live session's state and events byte-for-byte...
  assert.equal(first.replayed, first.live);
  // ...and is itself deterministic across runs.
  assert.equal(first.replayed, second.replayed);
  assert.ok(first.replayed.length > 0);
});
