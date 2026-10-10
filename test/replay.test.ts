import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattleFromSpecs, resolve } from '../src/rules/index.js';
import type { BattleEvent, BattleState, CardDefinition, CombatantSpec } from '../src/rules/types.js';
import { BattleSession, replay, type RecordedIntent, type ReplayResult } from '../src/session/index.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];

const cards = new Map([
  card('attack', { action: [{ kind: 'damage', amount: 6 }] }),
  card('defend', { action: [{ kind: 'defend', amount: 5 }] }),
  card('scout', { action: [{ kind: 'draw', amount: 3 }] }),
  card('venom', { action: [{ kind: 'poison', amount: 2, duration: 3 }] }),
  card('heavy', { actionCost: 2, action: [{ kind: 'damage', amount: 25 }] }),
  card('ember', { combo: { key: 'strike',  effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('ward', { action: [{ kind: 'shieldTeam', amount: 4 }] }),
  card('coin', { actionCost: 0, action: [{ kind: 'roll', sides: 4, hitsOn: 3, success: [{ kind: 'damage', amount: 2 }], failure: [{ kind: 'loseHp', amount: 1 }] }] })
]);

const duelSpecs: CombatantSpec[] = [
  { id: 'north', name: 'North', team: 0, controller: 'human', classId: 'duelist', maxHp: 40, energy: 3, handDraw: 4, initiativeBonus: 0, deck: 'duel' },
  { id: 'south', name: 'South', team: 1, controller: 'human', classId: 'duelist', maxHp: 40, energy: 3, handDraw: 4, initiativeBonus: 0, deck: 'duel' }
];
const decks = new Map([['duel', { cards: ['scout', 'attack', 'defend', 'venom', 'heavy', 'ember', 'heavy', 'attack', 'defend', 'ward'] }]]);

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
          ...(playable.targetIndices[playable.availableRows[0]!].length > 0 ? { targetIndex: playable.targetIndices[playable.availableRows[0]!][0] } : {}) }
      : { kind: 'END_TURN' as const };
    const { rejection } = session.submitIntent(index, intent);
    assert.equal(rejection, undefined, `driver intent rejected: ${rejection}`);
    log.push({ combatantIndex: index, intent });
  }
  assert.fail('driver never reached BATTLE_OVER');
}

const initialBattle = (): BattleState => {
  const state = createBattleFromSpecs(duelSpecs, 42, decks);
  // Battle creation deals a starting hand off the shuffled deck's end; undo that split (deck ++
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
  const seedA = createBattleFromSpecs(duelSpecs, 42, decks);
  const seedB = createBattleFromSpecs(duelSpecs, 99, decks);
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

test('replay coverage reaches deck reshuffle, effects, statuses, targeting, death, combo expiry, rolls, and completion', () => {
  // A slot pre-staged on turn 0 expires at the wrap to turn 2, so the driven game emits ComboExpired. A free
  // coin-flip Chance card in each opening hand rolls once per seat: on this seed, one hit and one miss.
  const withStagedSlot = (): BattleState => {
    const s = initialBattle();
    s.comboSlots[0] = { cardId: 'ember', ownerIndex: 0, key: 'strike', stagedTurn: 0 };
    for (const combatant of s.combatants) combatant.hand.unshift('coin');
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
  assert.ok(types.has('ComboExpired'), 'combo staging/expiry exercised');
  assert.ok(types.has('BattleEnded'), 'battle completion exercised');
  assert.ok(events.some(e => e.type === 'DieRolled' && e.success) && events.some(e => e.type === 'DieRolled' && !e.success), 'a Roll hit and a Roll miss exercised');
  assert.ok(state.combatants[0]!.deck.length < 10 || state.combatants[0]!.discard.length > 0 || state.combatants[0]!.exhaust.length > 0, 'deck flow exercised');
});
test('an empty-deck reshuffle replays identically', () => {
  // North's bonus outweighs any d20, so it opens both rounds.
  const initial = createBattleFromSpecs(duelSpecs.map((spec, index) => ({ ...spec, initiativeBonus: index === 0 ? 20 : 0 })), 7, decks);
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
  // Scout's draw reshuffles the discard; the turn-end discard then refills it, and the turn-2 draw of 4
  // runs the deck dry and reshuffles again.
  const archer = first.state.combatants[0]!;
  assert.ok(archer.hand.length === 4 && archer.deck.length === 1 && archer.discard.length === 0, 'discard was reshuffled into the deck');
  assert.notEqual(first.state.rngState, initial.rngState);
  assertReplayEqual(first, second);
});

// --- Immutability at the resolve boundary ---

test('resolve deep-clones at its boundary and never mutates caller-owned state', () => {
  const state = initialBattle();
  const callerState = structuredClone(state);
  const session = new BattleSession(state, cards);
  session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 });
  session.submitIntent(0, { kind: 'PLAY_CARD', cardIndex: 0, row: 'stage', targetIndex: 1 });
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
// --- Replay under every AI profile ---

/** duelSpecs with each seat's controller and AI profile overridden. */
const aiSpecs = (...seats: Array<{ controller: 'human' | 'ai'; aiProfile?: string }>): CombatantSpec[] =>
  duelSpecs.map((spec, index) => ({ ...spec, ...seats[index]! }));

/** Drives a battle to its end: the AI plays its own turns through the session, the human through `drive`'s choice. */
function driveWithAi(session: BattleSession): { events: unknown[] } {
  const events: unknown[] = [...session.openingEvents];
  for (let step = 0; step < 500; step++) {
    const state = session.state;
    if (state.phase === 'BATTLE_OVER') return { events };
    if (state.combatants[state.activeIndex]!.controller === 'ai') { events.push(...session.playAiTurn().events); continue; }
    const index = state.activeIndex;
    const playable = session.getValidActions(index).find(action => action.availableRows.length > 0);
    const intent = playable
      ? { kind: 'PLAY_CARD' as const, cardIndex: playable.cardIndex, row: playable.availableRows[0]!, ...(playable.targetIndices[playable.availableRows[0]!].length > 0 ? { targetIndex: playable.targetIndices[playable.availableRows[0]!][0] } : {}) }
      : { kind: 'END_TURN' as const };
    const result = session.submitIntent(index, intent);
    assert.equal(result.rejection, undefined);
    events.push(...result.events);
  }
  assert.fail('battle never ended');
}

test('a battle against an AI seat on the planner profile replays byte-identically from the initial state and human log', () => {
  const initial = createBattleFromSpecs(aiSpecs({ controller: 'human' }, { controller: 'ai', aiProfile: 'planner' }), 42, decks);
  const session = new BattleSession(initial, cards);
  const live = driveWithAi(session);
  assert.ok(session.intentLog.length > 0 && session.intentLog.every(entry => entry.combatantIndex === 0), 'only human intents are logged');
  const first = replay(initial, cards, session.intentLog);
  assert.equal(JSON.stringify(first.state), JSON.stringify(session.state));
  assert.equal(JSON.stringify(first.events), JSON.stringify(live.events));
  assertReplayEqual(first, replay(initial, cards, session.intentLog));
});

test('pvp with both seats AI on different profiles replays byte-identically from the initial state alone', () => {
  const initial = createBattleFromSpecs(aiSpecs({ controller: 'ai', aiProfile: 'planner' }, { controller: 'ai', aiProfile: 'rules' }), 7, decks);
  const session = new BattleSession(initial, cards);
  const live = driveWithAi(session);
  assert.equal(session.state.phase, 'BATTLE_OVER');
  assert.deepEqual(session.intentLog, []);
  const first = replay(initial, cards, []);
  assert.equal(JSON.stringify(first.state), JSON.stringify(session.state));
  assert.equal(JSON.stringify(first.events), JSON.stringify(live.events));
  assertReplayEqual(first, replay(initial, cards, []));
});

// --- Replay with Chance cards in a planner seat's hand ---

/** Fixture Chance cards: a backfiring gamble and an all-or-nothing one. */
const chanceCards = new Map([
  ...cards,
  card('reckless', { action: [{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 12 }], failure: [{ kind: 'loseHp', amount: 3 }] }] }),
  card('wild', { action: [{ kind: 'roll', sides: 4, hitsOn: 3, success: [{ kind: 'damage', amount: 10 }] }] })
]);
const chanceDecks = new Map([...decks, ['chance', { cards: ['reckless', 'wild', 'attack', 'defend', 'reckless', 'wild', 'venom', 'attack', 'reckless', 'wild'] }]]);

test('a battle where a planner-profile AI seat holds Chance cards replays byte-identically, its planning never moving the real rngState', () => {
  const specs = aiSpecs({ controller: 'human' }, { controller: 'ai', aiProfile: 'planner' }).map(spec => spec.id === 'south' ? { ...spec, deck: 'chance' } : spec);
  const initial = createBattleFromSpecs(specs, 42, chanceDecks);
  // Every intent the rules resolve, the AI's included, so the battle can be re-run by the rules alone.
  const resolved: RecordedIntent[] = [];
  const session = new BattleSession(initial, chanceCards, {}, {
    resolve: (state, intent, cardDefs, config) => {
      if (intent) resolved.push({ combatantIndex: state.activeIndex, intent: structuredClone(intent) });
      return resolve(state, intent, cardDefs, config);
    }
  });
  const live = driveWithAi(session);
  const rolls = (live.events as BattleEvent[]).filter(event => event.type === 'DieRolled' && event.combatantIndex === 1);
  assert.ok(rolls.some(event => event.type === 'DieRolled' && event.success) && rolls.some(event => event.type === 'DieRolled' && !event.success),
    'the planner seat rolled both a hit and a miss');

  const first = replay(initial, chanceCards, session.intentLog);
  assert.equal(JSON.stringify(first.state), JSON.stringify(session.state));
  assert.equal(JSON.stringify(first.events), JSON.stringify(live.events));
  assertReplayEqual(first, replay(initial, chanceCards, session.intentLog));

  // The same intents played by the rules alone, with no planner consulted, give the same battle: the planner's
  // forced outcomes never touched the real rngState or anything else in the live state.
  const unplanned = structuredClone(initial);
  unplanned.combatants[1]!.controller = 'human';
  const rulesOnly = replay(unplanned, chanceCards, resolved);
  rulesOnly.state.combatants[1]!.controller = 'ai';
  assert.equal(JSON.stringify(rulesOnly.state), JSON.stringify(session.state));
  assert.equal(JSON.stringify(rulesOnly.events), JSON.stringify(live.events));
});

// --- Replay of initiative ---

test('a recorded battle replays to the same state and events, every round\'s InitiativeRolled included', () => {
  // A +3 bonus on one seat, so the rolls matter without deciding every round.
  const specs = duelSpecs.map((spec, index) => ({ ...spec, initiativeBonus: index === 1 ? 3 : 0 }));
  const initial = createBattleFromSpecs(specs, 42, decks);
  const session = new BattleSession(initial, cards);
  const live = driveWithAi(session);
  const liveEvents = live.events as BattleEvent[];
  assert.equal(session.state.phase, 'BATTLE_OVER');

  const replayed = replay(initial, cards, session.intentLog);
  assert.equal(JSON.stringify(replayed.state), JSON.stringify(session.state));
  assert.equal(JSON.stringify(replayed.events), JSON.stringify(liveEvents));

  // The battle opens on round 1's roll, as stored in the initial state.
  assert.deepEqual(replayed.events[0], { type: 'InitiativeRolled', turnNumber: 1, order: initial.initiative });
  // One roll per round, each straight before that round's first TurnStarted, whose actor is the roll's winner.
  const rolls = replayed.events.flatMap((event, position) => event.type === 'InitiativeRolled' ? [{ event, next: replayed.events[position + 1] }] : []);
  assert.deepEqual(rolls.map(({ event }) => event.turnNumber), Array.from({ length: session.state.turnNumber }, (_, round) => round + 1));
  for (const { event, next } of rolls) {
    assert.deepEqual(next, { type: 'TurnStarted', turnNumber: event.turnNumber, activeIndex: event.order[0]!.combatantIndex });
  }
  assert.ok(new Set(rolls.map(({ event }) => event.order[0]!.combatantIndex)).size > 1, 'the lead changed hands between rounds');
});

// --- Replay under a rules config ---

test('a replay plays under the rules config it is given: the Vulnerable percentage changes the replayed damage', () => {
  const fireCards = new Map([
    ...cards,
    card('kindle', { actionCost: 0, tags: ['fire'], action: [{ kind: 'vulnerable', tag: 'fire', amount: 2, duration: 2 }] }),
    card('fire_bolt', { actionCost: 0, tags: ['fire'], action: [{ kind: 'damage', amount: 4 }] })
  ]);
  const initial = initialBattle();
  const actor = initial.activeIndex;
  const target = 1 - actor;
  initial.combatants[actor]!.hand = ['kindle', 'fire_bolt'];
  const log: RecordedIntent[] = [
    { combatantIndex: actor, intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: target } },
    { combatantIndex: actor, intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: target } }
  ];
  const boltDamage = (result: ReplayResult) => result.events.flatMap(e => e.type === 'DamageDealt' && e.targetIndex === target ? [e.amount] : []);
  // 2 stacks: 4 × (1 + 2 × 25%) = 6 by default; 4 × (1 + 2 × 100%) = 12 at 100% per stack.
  assert.deepEqual(boltDamage(replay(initial, fireCards, log)), [6]);
  const strong = replay(initial, fireCards, log, { vulnerablePercentPerStack: 100 });
  assert.deepEqual(boltDamage(strong), [12]);
  assertReplayEqual(strong, replay(initial, fireCards, log, { vulnerablePercentPerStack: 100 }));
});
