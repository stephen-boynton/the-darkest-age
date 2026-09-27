import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLASS_PLACEHOLDER_TINTS, classPlaceholder } from '../src/content/classes.js';

test('placeholder initials take the first letter of the first two words, uppercased', () => {
  assert.equal(classPlaceholder({ id: 'spider_queen', name: 'Spider Queen' }).initials, 'SQ');
  assert.equal(classPlaceholder({ id: 'baby_spider', name: 'baby spider' }).initials, 'BS');
  assert.equal(classPlaceholder({ id: 'x', name: 'Lord of  Ash' }).initials, 'LO', 'three words use the first two');
});

test('a one-word name gives its first two letters, only the first uppercased', () => {
  assert.equal(classPlaceholder({ id: 'warden', name: 'Warden' }).initials, 'Wa');
  assert.equal(classPlaceholder({ id: 'pyrotechnik', name: 'pyrotechnik' }).initials, 'Py');
  assert.equal(classPlaceholder({ id: 'warden', name: '  WARDEN ' }).initials, 'Wa');
});

test('a one-letter name gives that letter', () => {
  assert.equal(classPlaceholder({ id: 'x', name: 'x' }).initials, 'X');
});

test('the tint hashes the class id, so it is stable for an id and always from the palette', () => {
  const ids = ['warden', 'pyrotechnik', 'spider_queen', 'baby_spider', 'a', 'b', 'c', 'zz_top'];
  for (const id of ids) {
    const { tint } = classPlaceholder({ id, name: 'Anything' });
    assert.ok(CLASS_PLACEHOLDER_TINTS.includes(tint), `${id} tint ${tint} comes from the palette`);
    assert.equal(classPlaceholder({ id, name: 'Renamed Class' }).tint, tint, 'a rename keeps the tint');
  }
  assert.ok(new Set(ids.map(id => classPlaceholder({ id, name: 'N' }).tint)).size > 1, 'ids spread across tints');
});
