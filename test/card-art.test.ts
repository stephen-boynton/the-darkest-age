// Ticket 05: client card-art presentation seam (pure resolution half).
//
// The seam maps server-provided card metadata onto art URLs built only by the
// shared contract in src/content/art.ts (ADR 0002). It never calls the rules
// resolver, never reads the filesystem, and never invents card definitions —
// anything the server did not provide as usable art metadata degrades to the
// card-back fallback, so no broken or unsafe URL can reach the browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ART_URL_PREFIX, cardBackUrl } from '../src/content/art.js';
import { resolveCardArt } from '../src/client/card-art.js';

const url = (filename: string) => `${ART_URL_PREFIX}${filename}`;
const FACE = (family: string, tier: number) => url(`${family}_${tier}_emblem_text_panel.png`);
const HOVER = (family: string, tier: number) => url(`${family}_${tier}_text_panel.png`);

test('valid selected asset resolves identifier, emblem face, and hover URLs', () => {
	const resolved = resolveCardArt({ art_family: 'Fire_Card', art_tier: 3 });
	assert.deepEqual(resolved, {
		identifier: 'Fire_Card_3',
		faceUrl: FACE('Fire_Card', 3),
		hoverUrl: HOVER('Fire_Card', 3),
		fallback: false,
	});
});

test('missing tier defaults to tier 1 when a valid family is present', () => {
	const resolved = resolveCardArt({ art_family: 'Attack_Card' });
	assert.equal(resolved.identifier, 'Attack_Card_1');
	assert.equal(resolved.faceUrl, FACE('Attack_Card', 1));
	assert.equal(resolved.fallback, false);
});

test('no art metadata resolves to the card-back fallback', () => {
	for (const metadata of [undefined, null, {}, { art_tier: 2 }]) {
		const resolved = resolveCardArt(metadata);
		assert.equal(resolved.identifier, null);
		assert.equal(resolved.faceUrl, cardBackUrl());
		assert.equal(resolved.hoverUrl, cardBackUrl());
		assert.equal(resolved.fallback, true);
	}
});

test('unusable art metadata degrades consistently — never a null or unsafe URL', () => {
	for (const metadata of [
		{ art_family: '../evil', art_tier: 1 }, // path-unsafe family
		{ art_family: 'Fire_Card', art_tier: 0 }, // out-of-range tier
		{ art_family: 'Fire_Card', art_tier: 1.5 }, // non-integer tier
		{ art_family: 42, art_tier: 2 }, // wrong types
		{ art_family: '', art_tier: 2 }, // empty family
	]) {
		const resolved = resolveCardArt(metadata);
		assert.equal(resolved.identifier, null);
		assert.equal(resolved.fallback, true);
		assert.ok(resolved.faceUrl.startsWith(ART_URL_PREFIX), 'face URL stays under the public art prefix');
		assert.equal(resolved.faceUrl, cardBackUrl());
		assert.equal(resolved.hoverUrl, cardBackUrl());
	}
});
