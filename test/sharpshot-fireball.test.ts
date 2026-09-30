import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureCatalog } from './content-fixture.js';
import { resolve } from '../src/rules/index.js';
import type { BattleState, CardDefinition, Combatant } from '../src/rules/types.js';
import { combatantOrder } from './initiative-fixture.js';

const cards: ReadonlyMap<string, CardDefinition> = new Map(fixtureCatalog.cards.map(c => [c.id, c]));

const combatant = (id: string, team: number, overrides: Partial<Combatant> = {}): Combatant => ({
  id, name: id, team, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true, hp: 40, maxHp: 40, energy: 3, maxEnergy: 3,
  block: 0, deck: [], hand: [], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0, ...overrides
});

test('Sharpshot paired with Fireball damages every living enemy with both combo effects', () => {
  // The archer staged Sharpshot at the brute last turn; the wounded mage pairs with Fireball.
  const state: BattleState = {
    phase: 'MAIN', turnNumber: 2, activeIndex: 1, rngState: 7, winnerTeam: null,
    combatants: [
      combatant('archer', 0, { exhaust: ['sharpshot'] }),
      combatant('mage', 0, { hp: 15, hand: ['fireball'] }),
      combatant('brute', 1, { block: 2 }),
      combatant('imp', 1),
      combatant('ghost', 1, { alive: false, hp: 0 })
    ],
    synergySlots: [{ cardId: 'sharpshot', ownerIndex: 0, colour: 'red', stagedTurn: 1, targetIndex: 2 }, null, null, null, null],
    initiative: combatantOrder(0, 1, 2, 3)
  };
  const result = resolve(state, { kind: 'PLAY_CARD', cardIndex: 0, row: 'synergy', targetIndex: 3 }, cards);
  assert.deepEqual(result.events, [
    { type: 'CardPlayed', combatantIndex: 1, cardId: 'fireball', row: 'synergy', destination: 'exhaust' },
    { type: 'ComboFired', ownerIndex: 0, cardId: 'sharpshot', pairedIndex: 1, pairedCardId: 'fireball' },
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 2, amount: 4, blocked: 2, cause: 'damage' },
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 3, amount: 6, blocked: 0, cause: 'damage' },
    { type: 'DamageDealt', sourceIndex: 1, targetIndex: 2, amount: 8, blocked: 0, cause: 'damage' },
    { type: 'DamageDealt', sourceIndex: 1, targetIndex: 3, amount: 8, blocked: 0, cause: 'damage' }
  ]);
  assert.deepEqual(result.state.combatants.map(c => c.hp), [40, 15, 28, 26, 0]);
  assert.equal(result.state.combatants[1]!.energy, 1, 'Fireball costs 2 to stage');
});
