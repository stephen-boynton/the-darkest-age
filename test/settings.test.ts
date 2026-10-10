import assert from 'node:assert/strict';
import { test } from 'node:test';
import settingsJson from '../src/content/data/settings.json' with { type: 'json' };
import { AI_PROFILES } from '../src/rules/ai-profiles.js';
import { DEFAULT_SETTINGS, rulesConfigFor, validateSettings } from '../src/content/settings.js';
import { settings as loadedSettings } from '../src/content/data/settings.js';

const valid = () => structuredClone(DEFAULT_SETTINGS) as unknown as Record<string, unknown> & { planner: { weights: Record<string, unknown> } & Record<string, unknown> };

test('the shipped settings.json is valid and equals the built-in defaults', () => {
  assert.deepEqual(validateSettings(settingsJson), DEFAULT_SETTINGS);
});

test('the default planner settings match the planner profile the AI ships with', () => {
  assert.deepEqual(rulesConfigFor(DEFAULT_SETTINGS).aiProfiles?.planner, AI_PROFILES.planner);
  assert.equal(rulesConfigFor(DEFAULT_SETTINGS).initiativeDie, 20);
});

test('validateSettings rejects a non-object, unknown fields at every level, and missing fields', () => {
  assert.throws(() => validateSettings(null), /not an object/);
  assert.throws(() => validateSettings([]), /not an object/);
  assert.throws(() => validateSettings({ ...valid(), extra: 1 }), /unexpected field: extra/);
  const nested = valid(); nested.planner.extra = 1;
  assert.throws(() => validateSettings(nested), /planner has an unexpected field: extra/);
  const weights = valid(); weights.planner.weights.extra = 1;
  assert.throws(() => validateSettings(weights), /planner.weights has an unexpected field: extra/);
  const missing = valid(); delete missing.turnMs;
  assert.throws(() => validateSettings(missing), /invalid turnMs/);
  const noWeight = valid(); delete noWeight.planner.weights.ownHp;
  assert.throws(() => validateSettings(noWeight), /invalid planner.weights.ownHp/);
});

test('validateSettings enforces ranges, integers and the die list', () => {
  for (const [field, value] of [['turnMs', 100], ['turnMs', 60000.5], ['eventMs', 499], ['dieRolledMs', '900'], ['aiThinkMs', -1], ['aiThinkMs', Number.NaN]] as const) {
    assert.throws(() => validateSettings({ ...valid(), [field]: value }), new RegExp(`invalid ${field}`), `${field}=${String(value)}`);
  }
  assert.throws(() => validateSettings({ ...valid(), initiativeDie: 7 }), /invalid initiativeDie/);
  const budget = valid(); budget.planner.nodeBudget = 0;
  assert.throws(() => validateSettings(budget), /invalid planner.nodeBudget/);
  const weight = valid(); weight.planner.weights.ownHp = -0.1;
  assert.throws(() => validateSettings(weight), /invalid planner.weights.ownHp/);
  const fractional = valid(); fractional.planner.weights.ownHp = 0.25;
  assert.equal(validateSettings(fractional).planner.weights.ownHp, 0.25, 'weights may be fractional');
  assert.equal(validateSettings({ ...valid(), initiativeDie: 6, aiThinkMs: 1500 }).initiativeDie, 6);
});

test('rulesConfigFor carries the edited values into the planner profile', () => {
  const config = rulesConfigFor(validateSettings({ ...valid(), initiativeDie: 12, planner: { nodeBudget: 77, weights: { ...DEFAULT_SETTINGS.planner.weights, ownHp: 4 } } }));
  assert.equal(config.initiativeDie, 12);
  const planner = config.aiProfiles!.planner!;
  assert.equal(planner.search === 'turnPlan' && planner.nodeBudget, 77);
  assert.equal(planner.search === 'turnPlan' && planner.weights.ownHp, 4);
});

test('vulnerablePercentPerStack defaults to 25 when absent and accepts whole numbers from 1 to 100', () => {
  const absent = valid(); delete absent.vulnerablePercentPerStack;
  assert.equal(validateSettings(absent).vulnerablePercentPerStack, 25);
  assert.equal(validateSettings({ ...valid(), vulnerablePercentPerStack: 1 }).vulnerablePercentPerStack, 1);
  assert.equal(validateSettings({ ...valid(), vulnerablePercentPerStack: 100 }).vulnerablePercentPerStack, 100);
  for (const value of [0, 101, 12.5, '25', null, Number.NaN]) {
    assert.throws(() => validateSettings({ ...valid(), vulnerablePercentPerStack: value }), /invalid vulnerablePercentPerStack/, String(value));
  }
});

test('the settings the client and server load at startup carry the shipped Vulnerable percentage', () => {
  assert.equal(settingsJson.vulnerablePercentPerStack, 25);
  assert.equal(loadedSettings.vulnerablePercentPerStack, 25);
});

test('rulesConfigFor carries vulnerablePercentPerStack into the rules config', () => {
  assert.equal(rulesConfigFor(DEFAULT_SETTINGS).vulnerablePercentPerStack, 25);
  assert.equal(rulesConfigFor(validateSettings({ ...valid(), vulnerablePercentPerStack: 40 })).vulnerablePercentPerStack, 40);
});
