import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardTags, hasTag } from '../src/rules/index.js';
import type { CardDefinition } from '../src/rules/types.js';

const card = (def: Partial<CardDefinition>): CardDefinition => ({ id: 'c', name: 'c', colour: 'red', actionCost: 1, action: [], ...(def.combo ? { exhaust: true } : {}), ...def });

test('a card with a damage effect in its action is damage-tagged', () => {
  assert.equal(hasTag(card({ action: [{ kind: 'defend', amount: 2 }, { kind: 'damage', amount: 3 }] }), 'damage'), true);
});

test('a card with damageAll is damage-tagged', () => {
  assert.equal(hasTag(card({ action: [{ kind: 'damageAll', amount: 2 }] }), 'damage'), true);
});

test('damage in either Roll branch damage-tags the card', () => {
  const successOnly = card({ action: [{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 5 }] }] });
  const failureOnly = card({ action: [{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'heal', amount: 2 }], failure: [{ kind: 'damageAll', amount: 1 }] }] });
  assert.equal(hasTag(successOnly, 'damage'), true);
  assert.equal(hasTag(failureOnly, 'damage'), true);
});

test('damage in a combo effect or in the action damage-tags the card', () => {
  assert.equal(hasTag(card({ combo: { key: 'strike',  effect: { kind: 'damage', amount: 4 }, expiresAfterTurn: 1 } }), 'damage'), true);
  assert.equal(hasTag(card({ action: [{ kind: 'damage', amount: 2 }], combo: { key: 'strike',  effect: { kind: 'defend', amount: 4 }, expiresAfterTurn: 1 } }), 'damage'), true);
});

test('poison, HP loss and support cards are not damage-tagged', () => {
  assert.equal(hasTag(card({ action: [{ kind: 'poison', amount: 3, duration: 2 }] }), 'damage'), false);
  assert.equal(hasTag(card({ action: [{ kind: 'loseHp', amount: 2 }, { kind: 'draw', amount: 2 }] }), 'damage'), false);
  assert.equal(hasTag(card({ combo: { key: 'strike',  effect: { kind: 'shieldTeam', amount: 3 }, expiresAfterTurn: 1 } }), 'damage'), false);
  assert.deepEqual([...cardTags(card({ action: [{ kind: 'heal', amount: 3 }] }))], []);
});
