import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseEnemyIntent, vulnerableStatus } from '../src/rules/index.js';
import { BattleSession, createBattleSession, replay } from '../src/session/index.js';
import { fixtureCatalog } from './content-fixture.js';
import type { BattleEvent, BattleState, CardDefinition, Combatant, RulesConfig} from '../src/rules/types.js';
import { withSeatOrder } from './initiative-fixture.js';

const card = (id: string, def: Partial<CardDefinition>): [string, CardDefinition] => [id, {
  id, name: id, colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def
} as CardDefinition];

const cards = new Map([
  card('attack', { action: [{ kind: 'damage', amount: 6 }] }),
  card('defend', { action: [{ kind: 'defend', amount: 5 }] }),
  card('twin', { action: [{ kind: 'damage', amount: 4 }], combo: { key: 'strike',  effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('ember', { combo: { key: 'strike',  effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } }),
  card('expensive', { action: [{ kind: 'damage', amount: 20 }], actionCost: 5 }),
  // A Chance card whose miss backfires: d6, hits on 4+: Deal 15, or lose 3 HP.
  card('reckless', { action: [{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 15 }], failure: [{ kind: 'loseHp', amount: 3 }] }] }),
  card('kindle', { tags: ['fire'], action: [{ kind: 'vulnerable', tag: 'fire', amount: 2, duration: 2 }] }),
  card('blue_ember', { colour: 'blue', action: [{ kind: 'damage', amount: 3 }], combo: { key: 'strike',  effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 } })
]);

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'ai', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 20, maxHp: 20, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

const state = (combatants: Combatant[], overrides: Partial<BattleState> = {}): BattleState => withSeatOrder({
  phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null,
  comboSlots: [], combatants, ...overrides
});

/** An AI on the pass-order `rules` profile, which these tests describe. */
const ai = (overrides: Partial<Combatant> = {}) => combatant('ai', 1, { aiProfile: 'rules', hand: ['attack', 'twin'], ...overrides });
const human = () => combatant('p', 0, { controller: 'human' });

const catalog = fixtureCatalog;
const cardMap: ReadonlyMap<string, CardDefinition> = new Map(catalog.cards.map(c => [c.id, c]));

test('rules profile pass order: closes an existing pairable combo before staging or acting', () => {
  const s = state([human(), ai(), combatant('mate', 1, { hand: [] })], { activeIndex: 1 });
  s.comboSlots = [{ cardId: 'ember', ownerIndex: 2, key: 'strike', stagedTurn: 1 }];
  const intent = chooseEnemyIntent(s, cards);
  // twin is the first hand card whose combo key matches the pairable held slot.
  assert.deepEqual(intent, { kind: 'PLAY_CARD', cardIndex: 1, row: 'stage' });
});

test('rules profile pass order: stages a combo slot when no combo is closable', () => {
  const s = state([human(), ai()], { activeIndex: 1 });
  const intent = chooseEnemyIntent(s, cards);
  assert.deepEqual(intent, { kind: 'PLAY_CARD', cardIndex: 1, row: 'stage' });
});

test('rules profile pass order: plays a Chance card from the action row at its first valid target, even where a backfire could kill it', () => {
  for (const hp of [20, 3, 1]) {
    const s = state([human(), ai({ hand: ['reckless', 'attack'], hp }), combatant('p2', 0, { controller: 'human' })], { activeIndex: 1 });
    assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 }, `at ${hp} HP`);
  }
});

test('rules profile pass order: plays an affordable action card with a living-enemy target when no combo play exists', () => {
  const s = state([human(), ai({ hand: ['attack', 'expensive'] })], { activeIndex: 1 });
  const intent = chooseEnemyIntent(s, cards);
  assert.deepEqual(intent, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 });
  // A defend (non-targeted) play is made without a target index.
  const s2 = state([human(), ai({ hand: ['defend', 'attack'] })], { activeIndex: 1 });
  assert.deepEqual(chooseEnemyIntent(s2, cards), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' });
});

test('rules profile pass order: ends the turn when nothing is affordable', () => {
  const s = state([human(), ai({ hand: ['expensive'], energy: 1 })], { activeIndex: 1 });
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'END_TURN' });
});

test('AI targeting skips dead combatants via livingEnemies', () => {
  const s = state([combatant('p', 0, { controller: 'human', alive: false }), combatant('p2', 0, { controller: 'human' }), ai({ hand: ['attack'] })], { activeIndex: 2 });
  const intent = chooseEnemyIntent(s, cards);
  assert.deepEqual(intent, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 });
});

test('rules profile: a Vulnerable card is aimed at a living enemy, and the session accepts it', () => {
  const s = state([combatant('p', 0, { controller: 'human', alive: false }), combatant('p2', 0, { controller: 'human' }), combatant('mate', 1), ai({ hand: ['kindle'] })], { activeIndex: 3 });
  const intent = chooseEnemyIntent(s, cards);
  assert.deepEqual(intent, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 });
  const session = new BattleSession(s, cards);
  assert.equal(session.submitIntent(3, intent).rejection, undefined);
  assert.deepEqual(vulnerableStatus(session.state.combatants[1]!, 'fire'), { amount: 2, duration: 2 });
});

test('a scope-blocked staging is skipped: the card is played normally instead, never staged', () => {
  const s = state([human(), ai({ hand: ['blue_ember', 'attack'] })], { activeIndex: 1 });
  s.comboSlots = [{ cardId: 'blue_ember', ownerIndex: 0, key: 'strike', stagedTurn: 1 }];
  const config: RulesConfig = { comboScope: 'team' };
  const intent = chooseEnemyIntent(s, cards, config);
  assert.deepEqual(intent, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 });
});

test('chooseEnemyIntent is a pure function of state: same input, same intent, input unmutated', () => {
  const s = state([human(), ai()], { activeIndex: 1 });
  const frozen = structuredClone(s);
  const a = chooseEnemyIntent(s, cards);
  const b = chooseEnemyIntent(s, cards);
  assert.deepEqual(a, b);
  assert.deepEqual(s, frozen);
});

test('an AI with no profile plays the default, the turn planner, not the pass order', () => {
  // The pass order would stage twin; the planner sees nobody to pair with and attacks for more.
  const noProfile = ai();
  delete noProfile.aiProfile;
  const s = state([human(), noProfile], { activeIndex: 1 });
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 });
});

test('chooseEnemyIntent throws for an active combatant naming an unknown AI profile', () => {
  const s = state([human(), ai({ aiProfile: 'genius' })], { activeIndex: 1 });
  assert.throws(() => chooseEnemyIntent(s, cards), /unknown AI profile: genius/);
});

// --- Session-driven AI ---

test('Session plays AI turns through submitIntent with no rejections', () => {
  const s = state([human(), ai({ hand: ['attack', 'ember', 'expensive'], energy: 5 })], { activeIndex: 1 });
  const session = new BattleSession(s, cards);
  const result = session.playAiTurn();
  // AI plays ember (stage), then attack, then ends; every intent validated cleanly.
  // SPEC.md:125: the session records human intents only in intentLog.
  assert.deepEqual(session.intentLog, []);
  const types = result.events.map(e => e.type);
  assert.ok(types.includes('CardPlayed'));
  assert.ok(types.includes('DamageDealt'));
  assert.equal(session.state.phase, 'MAIN');
  assert.equal(session.state.activeIndex, 0);
});

test('a full seeded AI vs player battle completes without human input for the AI side', () => {
  const run = () => {
    const battle = createBattleSession('pve', 42, catalog).state;
    // Deterministic deck composition so the battle can run to completion: the enemy holds
    // repeated attacks, the player a mixed hand; no mid-battle randomness is exercised.
    battle.combatants[0]!.hand = ['defend', 'defend', 'defend', 'ember'];
    battle.combatants[0]!.deck = [];
    battle.combatants[1]!.hand = ['attack', 'attack', 'attack', 'attack', 'attack', 'attack', 'attack'];
    battle.combatants[1]!.deck = [];
    const session = new BattleSession(battle, cardMap);
    const events: BattleEvent[] = [...session.openingEvents];
    let guard = 0;
    while (session.state.phase !== 'BATTLE_OVER' && guard++ < 500) {
      if (session.state.combatants[session.state.activeIndex]?.controller === 'ai') events.push(...session.playAiTurn().events);
      else events.push(...session.submitIntent(session.state.activeIndex, { kind: 'END_TURN' }).events);
    }
    return { state: session.state, events, log: session.intentLog };
  };
  const first = run();
  const second = run();
  assert.equal(first.state.phase, 'BATTLE_OVER');
  assert.equal(first.state.winnerTeam, 1);
  assert.ok(first.events.length > 0);
  // Same seed and state produce identical event logs and intent sequences.
  assert.deepEqual(JSON.stringify(first), JSON.stringify(second));
});

test('replay re-drives the deterministic AI: empty human log still reproduces the AI turn', () => {
  const s = state([human(), ai({ hand: ['attack', 'ember'], energy: 5 })], { activeIndex: 1 });
  const session = new BattleSession(s, cards);
  const live = session.playAiTurn();
  // Human-only log: the AI turn produced no recorded intents.
  assert.deepEqual(session.intentLog, []);
  const result = replay(s, cards, session.intentLog);
  assert.equal(result.state.phase, 'MAIN');
  assert.equal(result.state.activeIndex, 0);
  assert.deepEqual(result.events, [...replay(s, cards, session.intentLog).events]);
  // The replayed events are the session's opening events followed by exactly the live AI turn's events.
  assert.deepEqual(result.events, [...session.openingEvents, ...live.events]);
});

test('rules profile: taunted, it targets only the taunter even when another enemy comes first', () => {
  const taunted = ai({ hand: ['attack'], statuses: { taunt: { amount: 0, duration: 2, source: 2 } } });
  const s = state([human(), taunted, combatant('p2', 0, { controller: 'human' })], { activeIndex: 1 });
  assert.deepEqual(chooseEnemyIntent(s, cards), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 2 });
});

test('rules profile: taunted, it never submits an attack-all card', () => {
  const sweepCards = new Map([...cards, card('sweep', { action: [{ kind: 'damageAll', amount: 5 }] })]);
  const taunted = ai({ hand: ['sweep', 'attack'], statuses: { taunt: { amount: 0, duration: 2, source: 2 } } });
  const s = state([human(), taunted, combatant('p2', 0, { controller: 'human' })], { activeIndex: 1 });
  assert.deepEqual(chooseEnemyIntent(s, sweepCards), { kind: 'PLAY_CARD', cardIndex: 1, row: 'action', targetIndex: 2 });
});
