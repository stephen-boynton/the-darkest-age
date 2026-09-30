import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AI_PROFILES, aiProfileOf, DEFAULT_PLANNER_PROFILE } from '../src/rules/ai-profiles.js';
import type { TurnPlanProfile } from '../src/rules/ai-profiles.js';

test('aiProfileOf reads the built-in table when no overrides are given', () => {
  assert.equal(aiProfileOf({}), AI_PROFILES.planner);
  assert.equal(aiProfileOf({ aiProfile: 'rules' }), AI_PROFILES.rules);
  assert.equal(AI_PROFILES.planner, DEFAULT_PLANNER_PROFILE);
});

test('an override replaces only the profile it names', () => {
  const tuned: TurnPlanProfile = { ...DEFAULT_PLANNER_PROFILE, nodeBudget: 50, weights: { ...DEFAULT_PLANNER_PROFILE.weights, ownHp: 3 } };
  assert.equal(aiProfileOf({}, { planner: tuned }), tuned);
  assert.equal(aiProfileOf({ aiProfile: 'rules' }, { planner: tuned }), AI_PROFILES.rules);
});

test('an unknown profile id still throws, overrides or not', () => {
  assert.throws(() => aiProfileOf({ aiProfile: 'nope' as never }, {}), /unknown AI profile/);
});
