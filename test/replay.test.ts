import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattle, type BattleFactory } from '../src/rules/index.js';
import type { BattleState, CardDefinition } from '../src/rules/types.js';
import { BattleSession, replay, type RecordedIntent, type ReplayResult } from '../src/session/index.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, synergyCost: 1, ...def
} as CardDefinition];

const cards = new Map([
  card('attack', { action: [{ kind: 'damage', amount: 6 }] }),
  card('defend', { action: [{ kind: 'defend', amount: 5 }] }),
  card('scout', { action: [{ kind: 'draw', amount: 3 }] }),
  card('venom', { action: [{ kind: 'poison', amount: 2, duration: 3 }] }),
  card('heavy', { actionCost: 2, action: [{ kind: 'damage', amount: 25 }] }),
  card('ember', { synergyCost: 1, synergy: { effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('ward', { action: [{ kind: 'shieldTeam', amount: 4 }] })
]);

const catalog: BattleFactory = {
  modeSpecs: {
    pve: [{ id: 'player', name: 'Player', team: 0, controller: 'human', maxHp: 40, energy: 3, deck: 'duel' },
          { id: 'enemy', name: 'Enemy', team: 1, controller: 'ai', maxHp: 40, energy: 3, deck: 'duel' }],
    coop: [{ id: 'warden', name: 'Warden', team: 0, controller: 'human', maxHp: 35, energy: 3, deck: 'duel' }],
    pvp: [{ id: 'north', name: 'North', team: 0, controller: 'human', maxHp: 40, energy: 3, deck: 'duel' },
          { id: 'south', name: 'South', team: 1, controller: 'human', maxHp: 40, energy: 3, deck: 'duel' }]
  },
  decks: new Map([['duel', ['scout', 'attack', 'defend', 'venom', 'heavy', 'ember', 'heavy', 'attack', 'defend', 'ward'] as readonly string[]]])
};

/** Plays every available card each turn (targeting the first suggested enemy), then ends the turn. */
function drive(session: BattleSession): RecordedIntent[] {
  const log: RecordedIntent[] = [];
  for (let step = 0; step < 500; step++) {
    const state = session.state;
    if (state.phase === 'BATTLE_OVER') return log;
    const index = state.activeIndex;
    const playable = session.getValidActions(index).find(action => action.availableRows.length > 0);
    const intent = playable && playable.availableRows.length > 0
      ? { kind: 'PLAY_CARD' as const, cardIndex: playable.cardIndex, row: playable.availableRows[0]!,
          ...(playable.targetIndices.length > 0 ? { targetIndex: playable.targetIndices[0] } : {}) }
      : { kind: 'END_TURN' as const };
    const { rejection } = session.submitIntent(index, intent);
    assert.equal(rejection, undefined, `driver intent rejected: ${rejection}`);
    log.push({ combatantIndex: index, intent });
  }
  assert.fail('driver never reached BATTLE_OVER');
}

const initialBattle = (): BattleState => {
  const state = createBattle('pvp', 42, catalog);
  // createBattle now deals a starting hand off the shuffled deck's end; undo that split (deck ++
  // reverse(hand) reconstructs the pre-deal shuffled order, since drawCards pops from the end) before
  // overriding the hand with this scenario's hand-picked cards, so the driven playthrough still draws
  // through the same shuffled pool it always did.
  for (const combatant of state.combatants) {
    combatant.deck = [...combatant.deck, ...[...combatant.hand].reverse()];
    combatant.hand = [];
  }
  state.combatants[0]!.hand = ['heavy', 'venom', 'scout', 'ward', 'ember'];
  state.combatants[1]!.hand = ['scout', 'attack', 'defend', 'heavy', 'ember'];
  return state;
};

// --- Deterministic replay: same mode, seed, and intent log ---

/** Asserts two replays agree deeply and byte-for-byte on both state and events. */
const assertReplayEqual = (a: ReplayResult, b: ReplayResult): void => {
  assert.deepEqual(b.state, a.state);
  assert.deepEqual(b.events, a.events);
  assert.equal(JSON.stringify(b.state), JSON.stringify(a.state));
  assert.equal(JSON.stringify(b.events), JSON.stringify(a.events));
};

test('two sessions with the same mode, seed, and human intents produce deeply equal final states', () => {
  const a = drive(new BattleSession(initialBattle(), cards));
  const b = drive(new BattleSession(initialBattle(), cards));
  const first = replay(initialBattle(), cards, a);
  const second = replay(initialBattle(), cards, b);
  assertReplayEqual(first, second);
});

test('the same replay also produces a byte-identical event sequence', () => {
  const intents = drive(new BattleSession(initialBattle(), cards));
  const first = replay(initialBattle(), cards, intents);
  const second = replay(initialBattle(), cards, intents);
  assertReplayEqual(first, second);
});

test('different seeds shuffle the decks differently while each seed replays identically', () => {
  const seedA = createBattle('pvp', 42, catalog);
  const seedB = createBattle('pvp', 99, catalog);
  assert.notDeepEqual(seedA.combatants[0]!.deck, seedB.combatants[0]!.deck);
  for (const state of [seedA, seedB]) {
    state.combatants[0]!.hand = ['scout'];
    state.combatants[1]!.hand = ['scout'];
  }
  const intents: RecordedIntent[] = [
    { combatantIndex: 0, intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' } },
    { combatantIndex: 0, intent: { kind: 'END_TURN' } },
    { combatantIndex: 1, intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' } },
    { combatantIndex: 1, intent: { kind: 'END_TURN' } }
  ];
  assert.deepEqual(replay(seedB, cards, intents), replay(seedB, cards, intents));
  assert.notDeepEqual(replay(seedA, cards, intents).state.combatants[0]!.hand, replay(seedB, cards, intents).state.combatants[0]!.hand);
});

// --- Replay coverage of the full feature surface ---

test('replay coverage reaches deck reshuffle, effects, statuses, targeting, death, synergy expiry, and completion', () => {
  // A slot pre-staged on turn 0 expires at the wrap to turn 2, so the driven game emits SynergyExpired.
  const withStagedSlot = (): BattleState => {
    const s = initialBattle();
    s.synergySlots[0] = { cardId: 'ember', ownerIndex: 0, colour: 'red', stagedTurn: 0 };
    return s;
  };
  const intents = drive(new BattleSession(withStagedSlot(), cards));
  const { state, events } = replay(withStagedSlot(), cards, intents);
  assert.equal(state.phase, 'BATTLE_OVER');
  assert.ok(state.winnerTeam !== null);
  assert.ok(state.combatants.some(c => !c.alive));
  const types = new Set(events.map(e => e.type));
  assert.ok(types.has('CardsDrawn'), 'deck flow (CardsDrawn) exercised');
  assert.ok(events.some(e => e.type === 'TurnStarted' && e.turnNumber > 1), 'turn advancement exercised');
  assert.ok(types.has('BlockGained') && types.has('DamageDealt'), 'effects exercised');
  assert.ok(state.combatants.some(c => Object.keys(c.statuses).length > 0), 'status changes exercised');
  assert.ok(intents.some(i => i.intent.kind === 'PLAY_CARD' && i.intent.targetIndex !== undefined), 'targeting exercised');
  assert.ok(types.has('ActorDied'), 'death exercised');
  assert.ok(types.has('SynergyExpired'), 'synergy staging/expiry exercised');
  assert.ok(types.has('BattleEnded'), 'battle completion exercised');
  assert.ok(state.combatants[0]!.deck.length < 10 || state.combatants[0]!.discard.length > 0 || state.combatants[0]!.exhaust.length > 0, 'deck flow exercised');
});
test('an empty-deck reshuffle replays identically', () => {
  const initial = createBattle('pvp', 7, catalog);
  initial.combatants[0]!.hand = ['scout'];
  initial.combatants[0]!.deck = [];
  initial.combatants[0]!.discard = ['attack', 'ember', 'heavy', 'venom'];
  initial.combatants[1]!.hand = ['defend'];
  const intents: RecordedIntent[] = [
    { combatantIndex: 0, intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' } },
    { combatantIndex: 0, intent: { kind: 'END_TURN' } },
    { combatantIndex: 1, intent: { kind: 'END_TURN' } }
  ];
  const first = replay(initial, cards, intents);
  const second = replay(initial, cards, intents);
  assert.ok(first.state.combatants[0]!.deck.length === 2 && first.state.combatants[0]!.discard.length === 0, 'discard was reshuffled into the deck');
  assert.notEqual(first.state.rngState, initial.rngState);
  assertReplayEqual(first, second);
});

// --- Immutability at the resolve boundary ---

test('resolve deep-clones at its boundary and never mutates caller-owned state', () => {
  const state = initialBattle();
  const callerState = structuredClone(state);
  const session = new BattleSession(state, cards);
  session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 });
  session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy', targetIndex: 1 });
  // The caller-owned initial state (and the cloned copy taken before the session ran) are untouched.
  assert.equal(JSON.stringify(state), JSON.stringify(callerState));

  // resolve() itself: nested structures are cloned, not aliased.
  const before = structuredClone(state);
  const result = replay(state, cards, [{ combatantIndex: 0, intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 } }]);
  assert.deepEqual(state, before);
  assert.notEqual(result.state, state);
  assert.notEqual(result.state.combatants[0], state.combatants[0]);
  assert.notEqual(result.state.combatants[0]!.statuses, state.combatants[0]!.statuses);
});

// --- No uncontrolled nondeterminism ---

test('no uncontrolled randomness, wall-clock time, or timers affect results', () => {
  const originalRandom = Math.random;
  const originalNow = Date.now;
  Math.random = () => { throw new Error('Math.random used during resolve'); };
  Date.now = () => { throw new Error('Date.now used during resolve'); };
  const originalTimeout = globalThis.setTimeout;
  let timerArmed = false;
  globalThis.setTimeout = (() => { timerArmed = true; throw new Error('setTimeout used during resolve'); }) as unknown as typeof setTimeout;
  try {
    const intents = drive(new BattleSession(initialBattle(), cards));
    const first = replay(initialBattle(), cards, intents);
    const second = replay(initialBattle(), cards, intents);
    assertReplayEqual(first, second);
    assert.equal(timerArmed, false);
  } finally {
    Math.random = originalRandom;
    Date.now = originalNow;
    globalThis.setTimeout = originalTimeout;
  }
});