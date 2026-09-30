// Battle stage geometry: the turn tracker's column (initiative ticket 03)
// sits in space no other region uses, and no existing region moved for it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHROME, centerPlaySlotRect, LOGICAL_HEIGHT, LOGICAL_WIDTH, MAX_ENEMY_SLOTS, panelRect, REGIONS, TRACKER, type Rect } from '../src/client/stage-layout.js';

function overlaps(a: Rect, b: Rect): boolean {
	return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

test('the turn tracker sits on the stage', () => {
	assert.ok(TRACKER.x >= 0 && TRACKER.y >= 0);
	assert.ok(TRACKER.x + TRACKER.width <= LOGICAL_WIDTH && TRACKER.y + TRACKER.height <= LOGICAL_HEIGHT);
});

test('the turn tracker runs between the header and the synergy strip, clear of the event log', () => {
	assert.equal(overlaps(TRACKER, REGIONS.header), false);
	assert.equal(overlaps(TRACKER, REGIONS.synergyStrip), false);
	assert.equal(overlaps(TRACKER, CHROME.eventLog), false);
});

test('the turn tracker stays left of the widest enemy row and the widest center play row', () => {
	for (let slot = 0; slot < MAX_ENEMY_SLOTS; slot++) {
		assert.equal(overlaps(TRACKER, panelRect({ kind: 'enemy-row', slot }, MAX_ENEMY_SLOTS)), false, `enemy slot ${slot}`);
	}
	for (let slot = 0; slot < 8; slot++) {
		assert.equal(overlaps(TRACKER, centerPlaySlotRect(slot, 8)), false, `center play slot ${slot}`);
	}
});

test('the turn tracker holds eight rows of about 44px under its caption', () => {
	assert.ok(TRACKER.height >= 8 * 40 + 20, `${TRACKER.height}px`);
});

test('no existing region moved for the turn tracker', () => {
	assert.deepEqual(REGIONS.header, { x: 0, y: 0, width: 1600, height: 44 });
	assert.deepEqual(REGIONS.synergyStrip, { x: 0, y: 428, width: 1600, height: 70 });
	assert.deepEqual(CHROME.eventLog, { x: 16, y: 506, width: 240, height: 378 });
	assert.equal(panelRect({ kind: 'enemy-row', slot: 0 }, 4).x, 164);
	assert.equal(centerPlaySlotRect(0, 8).x, 116);
});
