// Ticket 06: draw redaction per viewer at the Session layer.
// The Rules layer keeps emitting the full cardIds array; the Session layer
// redacts CardsDrawn.cardIds to null (count preserved) for every viewer
// other than the drawing combatant, including spectators (viewerIndex -1).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { redactEventsForViewer, replay, BattleSession } from '../src/session/index.js';
import type { BattleEvent, BattleState, CardDefinition } from '../src/rules/types.js';
import { withSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];
const cards = new Map([
  card('scout', { action: [{ kind: 'draw', amount: 2 }] })
]);

const combatant = (id: string, team: number, overrides: Partial<BattleState['combatants'][number]> = {}): BattleState['combatants'][number] => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: ['ember', 'defend'], hand: ['scout'], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const state = (overrides: Partial<BattleState> = {}): BattleState => withSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null, comboSlots: [],
  combatants: [combatant('a', 0), combatant('b', 1)], ...overrides
});

const drawn = (combatantIndex: number, cardIds: string[]): BattleEvent =>
  ({ type: 'CardsDrawn', combatantIndex, cardIds, count: cardIds.length });
const redacted = (combatantIndex: number, count: number): BattleEvent =>
  ({ type: 'CardsDrawn', combatantIndex, cardIds: null, count });

test('drawing viewer keeps full cardIds, other viewers see cardIds null with count preserved', () => {
  const events = [drawn(0, ['ember', 'defend'])];
  const drawer = redactEventsForViewer(events, 0);
  const opponent = redactEventsForViewer(events, 1);
  assert.deepEqual(drawer, [drawn(0, ['ember', 'defend'])]);
  assert.deepEqual(opponent, [redacted(0, 2)]);
});

test('redaction is seat-aware: the drawing seat always keeps its own cardIds', () => {
  const events = [drawn(1, ['ember']), { type: 'BlockGained', targetId: 'a', amount: 5 } as BattleEvent, drawn(0, ['defend', 'ember'])];
  const seat1 = redactEventsForViewer(events, 1);
  assert.deepEqual(seat1[0], drawn(1, ['ember']));
  assert.deepEqual(seat1[1], { type: 'BlockGained', targetId: 'a', amount: 5 });
  assert.deepEqual(seat1[2], redacted(0, 2));
});

test('spectator seat (-1) sees every CardsDrawn redacted', () => {
  const events = [drawn(0, ['ember']), drawn(1, ['defend'])];
  const spectator = redactEventsForViewer(events, -1);
  assert.deepEqual(spectator, [redacted(0, 1), redacted(1, 1)]);
});

test('non-CardsDrawn events pass through unchanged and the input array is not mutated', () => {
  const events: BattleEvent[] = [drawn(0, ['ember']), { type: 'TurnStarted', turnNumber: 1, activeIndex: 0 }];
  const before = JSON.stringify(events);
  redactEventsForViewer(events, 1);
  assert.equal(JSON.stringify(events), before);
});

test('a DieRolled passes through unchanged for every seat, spectators included', () => {
  const rolled: BattleEvent = { type: 'DieRolled', combatantIndex: 0, cardId: 'reckless', sides: 6, hitsOn: 4, value: 5, success: true };
  for (const seat of [0, 1, -1]) assert.deepEqual(redactEventsForViewer([rolled], seat), [rolled], `seat ${seat}`);
});

test('replay: redacted per-viewer event views are deterministic and seat-aware', () => {
  const initial = state();
  const intents = [{ combatantIndex: 0, intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' } as const }];
  const { events } = replay(initial, cards, intents);
  const first = redactEventsForViewer(events, 0);
  const second = redactEventsForViewer(events, 1);
  // Rules layer still emits the full array.
  const raw = events.filter(e => e.type === 'CardsDrawn');
  assert.ok(raw.every(e => e.type !== 'CardsDrawn' || e.cardIds !== null));
  assert.ok(raw.length > 0, 'draw exercised');
  // Drawing viewer sees the ids the rules layer emitted.
  assert.deepEqual(first.filter(e => e.type === 'CardsDrawn'), raw);
  // Opponent sees null ids with counts preserved, byte-identical across replays.
  const replayed = replay(initial, cards, intents);
  assert.deepEqual(redactEventsForViewer(replayed.events, 1), second);
  assert.deepEqual(second.filter(e => e.type === 'CardsDrawn'), [redacted(0, 2)]);
});

test('submitIntent with a viewerIndex returns redacted events for that viewer', () => {
  const session = new BattleSession(state(), cards);
  const asDrawer = session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, 0);
  assert.ok(asDrawer.events.some(e => e.type === 'CardsDrawn' && e.cardIds !== null));
  const asOpponent = new BattleSession(state(), cards).submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, 1);
  assert.ok(asOpponent.events.some(e => e.type === 'CardsDrawn' && e.cardIds === null));
  assert.ok(asOpponent.events.every(e => e.type !== 'CardsDrawn' || e.count === 2));
  // No viewerIndex: raw rules events unchanged (default behaviour preserved).
  const raw = new BattleSession(state(), cards).submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' });
  assert.ok(raw.events.some(e => e.type === 'CardsDrawn' && e.cardIds !== null));
});

test('spectator viewer (-1) on submitIntent sees every draw redacted', () => {
  const session = new BattleSession(state(), cards);
  const { events } = session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, -1);
  assert.deepEqual(events.filter(e => e.type === 'CardsDrawn'), [redacted(0, 2)]);
});

test('a turn-end HandDiscarded reaches every viewer, spectators included, with its cardIds intact', () => {
  for (const viewer of [0, 1, -1]) {
    const session = new BattleSession(state(), cards);
    const { events } = session.submitIntent(0, { kind: 'END_TURN' }, viewer);
    assert.deepEqual(events.filter(e => e.type === 'HandDiscarded'), [{ type: 'HandDiscarded', combatantIndex: 0, cardIds: ['scout'] }], `viewer ${viewer}`);
    assert.deepEqual(session.viewForSeat(viewer).combatants[0]!.discard, ['scout'], 'the discard pile shows the same cards');
  }
});

test('the view carries this round\'s initiative, identical for every viewer and never redacted', () => {
  const initiative = [
    { combatantIndex: 1, roll: 14, bonus: 3, total: 17 },
    { combatantIndex: 0, roll: 9, bonus: 0, total: 9 }
  ];
  const session = new BattleSession(state({ activeIndex: 1, initiative }), cards);
  for (const viewer of [0, 1, -1]) {
    assert.deepEqual(session.viewForSeat(viewer).initiative, initiative, `viewer ${viewer}`);
    assert.deepEqual(redactEventsForViewer(session.openingEvents, viewer)[0], { type: 'InitiativeRolled', turnNumber: 1, order: initiative }, `viewer ${viewer}`);
  }
  // A copy: a viewer can't reach the session's state through it.
  session.viewForSeat(0).initiative.reverse();
  assert.deepEqual(session.viewForSeat(-1).initiative, initiative);

  // Round 2's roll reaches every viewer the same way, and the view follows it.
  session.submitIntent(1, { kind: 'END_TURN' });
  for (const viewer of [0, 1, -1]) {
    const wrap = new BattleSession(session.state, cards);
    const { events } = wrap.submitIntent(0, { kind: 'END_TURN' }, viewer);
    const rolled = events.find(e => e.type === 'InitiativeRolled');
    assert.ok(rolled && rolled.type === 'InitiativeRolled' && rolled.turnNumber === 2, `viewer ${viewer} sees round 2's roll`);
    assert.deepEqual(wrap.viewForSeat(viewer).initiative, rolled.order, `viewer ${viewer}`);
    assert.equal(rolled.order.length, 2);
  }
});
