import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattleSession } from '../src/session/index.js';
import { resolve } from '../src/rules/resolve.js';
import type { BattleEvent, BattleState, CardDefinition, Intent } from '../src/rules/types.js';
import { fixtureCatalog } from './content-fixture.js';
import { pinSeatOrder } from './initiative-fixture.js';

const catalog = fixtureCatalog;
const cards = new Map<string, CardDefinition>(catalog.cards.map(c => [c.id, c]));

test('shipped content defines the Ember and Mend synergy cards and the coop_skirmish deck', () => {
  const ember = catalog.cards.find(c => c.id === 'ember');
  const mend = catalog.cards.find(c => c.id === 'mend');
  assert.deepEqual(ember?.synergy, { effect: { kind: 'damage', amount: 8 }, expiresAfterTurn: 1 });
  assert.deepEqual(mend?.synergy, { effect: { kind: 'heal', amount: 5 }, expiresAfterTurn: 1 });
  assert.deepEqual(catalog.decks.get('coop_skirmish')?.cards, ['attack', 'attack', 'defend', 'mend', 'ember', 'ember', 'fire_strike']);
  assert.ok(catalog.modeSpecs.coop.every(seat => catalog.decks.has(catalog.classes.get(seat.classId)!.defaultDeck)));
});

/**
 * Replaces the combatant's dealt starting hand with exactly the wanted cards, drawn from whichever of
 * their own hand/deck currently holds each one (battle creation deals a starting hand, so a wanted card
 * may already be in hand rather than the deck).
 */
function dealHand(state: BattleState, index: number, wanted: string[]): void {
  const combatant = state.combatants[index]!;
  const pool = [...combatant.hand, ...combatant.deck];
  combatant.hand = [];
  combatant.deck = [];
  for (const cardId of wanted) {
    const at = pool.indexOf(cardId);
    assert.ok(at >= 0, `${combatant.id} deck lacks ${cardId}`);
    pool.splice(at, 1);
    combatant.hand.push(cardId);
  }
  combatant.deck = pool;
}

/** Steps one intent, then auto-advances TURN_START/TURN_END phases exactly as BattleSession does. */
function step(state: BattleState, intent: Intent, events: BattleEvent[]): BattleState {
  let result = resolve(state, intent, cards);
  events.push(...result.events);
  while (result.state.phase === 'TURN_START' || result.state.phase === 'TURN_END') {
    result = resolve(result.state, null, cards);
    events.push(...result.events);
  }
  return result.state;
}

const SEED = 7;

/** Runs the seeded coop demonstration; returns the final state and the full event log. */
function runCoopBattle(): { state: BattleState; events: BattleEvent[] } {
  // The scenario scripts each seat's turn, so it pins turn order to seat order (warden, pyre, wight) every round.
  const initial = { ...pinSeatOrder(createBattleSession('coop', SEED, catalog).state), activeIndex: 0 };
  // Seeded scenario adjustments: pyre starts wounded so the Mend combo heal is observable, and each
  // ally is dealt the cards they need from their own shuffled deck. Wight keeps its shipped deck.
  initial.combatants[1]!.hp = 30;
  // The warden needs Mend on turn 2, after its turn-1 hand is discarded: stack it on top of its deck
  // so its turn-2 draw takes it first.
  dealHand(initial, 0, ['ember']);
  const warden = initial.combatants[0]!;
  warden.deck.splice(warden.deck.indexOf('mend'), 1);
  warden.deck.push('mend');
  dealHand(initial, 1, ['ember', 'mend']);
  // 'ward' is not part of the shipped coop_skirmish deck (the ticket fixes its contents), so the
  // seeded scenario places one copy directly in pyre's hand to exercise shieldTeam in battle.
  initial.combatants[1]!.hand.push('ward');
  dealHand(initial, 2, ['attack']);

  const events: BattleEvent[] = [];
  let state = initial;
  // Turn 1, warden: stage Ember for an Ember combo.
  state = step(state, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, events);
  state = step(state, { kind: 'END_TURN' }, events);
  // Turn 1, pyre: pair Ember (combo damage from the held slot's owner), stage Mend, shield the team.
  state = step(state, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, events);
  state = step(state, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, events); // mend
  state = step(state, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, events); // ward
  state = step(state, { kind: 'END_TURN' }, events);
  // Wight (ai) attacks the first ally: the team shield absorbs part of the blow.
  state = step(state, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }, events);
  state = step(state, { kind: 'END_TURN' }, events);
  // Turn 2, warden: pair Mend with pyre's staged slot for the combo heal on pyre.
  state = step(state, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy' }, events);
  return { state, events };
}

test('a seeded coop battle demonstrates Ember and Mend combos plus team shielding end to end', () => {
  const { state, events } = runCoopBattle();

  // Ember combo: both cards contribute, each sourced from its own owner (warden, then the pairing
  // pyre) and hitting their first living enemy for the Ember synergy damage, and both slots clear.
  assert.deepEqual(events.filter(e => e.type === 'ComboFired'), [
    { type: 'ComboFired', ownerIndex: 0, cardId: 'ember', pairedIndex: 1, pairedCardId: 'ember' },
    { type: 'ComboFired', ownerIndex: 1, cardId: 'mend', pairedIndex: 0, pairedCardId: 'mend' }
  ]);
  assert.ok(events.some(e => e.type === 'CardPlayed' && e.cardId === 'ember' && e.row === 'synergy' && e.destination === 'exhaust'));
  assert.ok(events.some(e => e.type === 'DamageDealt' && e.sourceIndex === 0 && e.targetIndex === 2 && e.amount === 8 && e.blocked === 0));
  assert.ok(events.some(e => e.type === 'DamageDealt' && e.sourceIndex === 1 && e.targetIndex === 2 && e.amount === 8 && e.blocked === 0));

  // Team shielding: one BlockGained per living ally, the source (pyre) included, correct targetId.
  assert.deepEqual(events.filter(e => e.type === 'BlockGained'), [
    { type: 'BlockGained', targetId: 'warden', amount: 4 },
    { type: 'BlockGained', targetId: 'pyre', amount: 4 }
  ]);

  // Mend combo: heals the held slot's owner (pyre) from 30 back to full, and the pairing warden too.
  assert.equal(state.combatants[1]!.hp, 35);

  // Wight's attack was partly absorbed by the team shield (4 blocked, 2 hp loss for warden).
  assert.ok(events.some(e => e.type === 'DamageDealt' && e.sourceIndex === 2 && e.targetIndex === 0 && e.amount === 2 && e.blocked === 4));

  // Final state: both combos resolved cleanly, no dead slots, correct hp/block, turn advanced. Pyre
  // keeps its own team shield until its next turn start.
  assert.deepEqual(state.synergySlots, [null, null, null]);
  assert.deepEqual(state.combatants.map(c => [c.hp, c.block]), [[35, 0], [35, 4], [74, 0]]);
  assert.equal(state.turnNumber, 2);
  assert.equal(state.phase, 'MAIN');
});

test('the seeded coop battle replays identically from the same seed', () => {
  const a = runCoopBattle();
  const b = runCoopBattle();
  assert.deepEqual(b.state, a.state);
  assert.deepEqual(b.events, a.events);
  assert.equal(JSON.stringify(b.events), JSON.stringify(a.events));
});
