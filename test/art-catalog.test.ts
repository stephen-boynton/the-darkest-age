// Ticket 03: art-family identifier contract — deterministic discovery.
// The contract module is pure and shared verbatim by the editor, the asset
// serving boundary, and the game client.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	ART_URL_PREFIX,
	CARD_BACK_FAMILY,
	artIdentifier,
	cardBackUrl,
	classImageUrl,
	PORTRAIT_URL_PREFIX,
	portraitUrlToFilename,
	discoverArtCatalog,
	parseArtFilename,
	parseArtIdentifier,
	variantFilename,
	variantUrl,
} from '../src/content/art.js';

test('parses family/tier/role from canonical emblem and hover filenames', () => {
	assert.deepEqual(parseArtFilename('Attack_Card_1_emblem_text_panel.png'), {
		kind: 'variant', family: 'Attack_Card', tier: 1, role: 'emblem',
	});
	assert.deepEqual(parseArtFilename('Water_Card_9_text_panel.png'), {
		kind: 'variant', family: 'Water_Card', tier: 9, role: 'hover',
	});
});

test('rejects copy artifacts regardless of position or count', () => {
	assert.equal(parseArtFilename('Attack_Card_1 copy_emblem_text_panel.png'), null);
	assert.equal(parseArtFilename('Attack_Card_1_emblem_text_panel copy.png'), null);
	assert.equal(parseArtFilename('Attack_Card_1 copy 2_emblem_text_panel.png'), null);
});

test('rejects arbitrary PNGs and malformed names', () => {
	assert.equal(parseArtFilename('random.png'), null);
	assert.equal(parseArtFilename('Attack_Card_1_emblem_text_panel.jpg'), null);
	assert.equal(parseArtFilename('_1_emblem_text_panel.png'), null);
	// Deterministic tier rule: the last numeric segment before the suffix is the tier.
	assert.deepEqual(parseArtFilename('Attack_Card_1_2_emblem_text_panel.png'), {
		kind: 'variant', family: 'Attack_Card_1', tier: 2, role: 'emblem',
	});
	// A non-numeric segment before the suffix makes it an untiered special asset.
	assert.deepEqual(parseArtFilename('Attack_Card_x_emblem_text_panel.png'), {
		kind: 'special', family: 'Attack_Card_x',
	});
	assert.equal(parseArtFilename('Attack_Card_1_emblem_text_panel.png/evil.png'), null);
	assert.equal(parseArtFilename(''), null);
});

test('recognises the card back and other untiered special files as named/special roles, not card art', () => {
	assert.deepEqual(parseArtFilename('Back_Card_emblem_text_panel.png'), { kind: 'cardBack' });
	assert.deepEqual(parseArtFilename('Back_Card_text_panel.png'), { kind: 'cardBack' });
	assert.deepEqual(parseArtFilename('Card_Level_emblem_text_panel.png'), { kind: 'special', family: 'Card_Level' });
	// Special files never appear as selectable variants.
	const catalog = discoverArtCatalog(['Back_Card_emblem_text_panel.png', 'Card_Level_emblem_text_panel.png']);
	assert.deepEqual(catalog.selectable, []);
	assert.equal(catalog.hasCardBack, true);
	assert.deepEqual(catalog.specialFamilies, ['Card_Level']);
});

test('discovery lists only emblem-bearing variants, excluding hover-only files', () => {
	const catalog = discoverArtCatalog([
		'Attack_Card_1_emblem_text_panel.png',
		'Attack_Card_2_text_panel.png', // hover-only: not selectable
		'Fire_Card_1_text_panel.png',
	]);
	assert.deepEqual(catalog.selectable, [{ family: 'Attack_Card', tier: 1 }]);
	assert.deepEqual(catalog.entries, [
		{ family: 'Attack_Card', tier: 1, hasEmblem: true, hasHover: false },
		{ family: 'Attack_Card', tier: 2, hasEmblem: false, hasHover: true },
		{ family: 'Fire_Card', tier: 1, hasEmblem: false, hasHover: true },
	]);
});

test('discovery deduplicates and sorts deterministically regardless of input order', () => {
	const files = [
		'Water_Card_2_emblem_text_panel.png',
		'Attack_Card_9_emblem_text_panel.png',
		'Attack_Card_1_emblem_text_panel.png',
		'Attack_Card_1_emblem_text_panel.png', // exact duplicate
		'Fire_Card_1 copy_emblem_text_panel.png', // copy artifact dedupe target
		'Fire_Card_1_emblem_text_panel.png',
		'Bleeding_Card_3_emblem_text_panel.png',
	];
	const expected = [
		{ family: 'Attack_Card', tier: 1 },
		{ family: 'Attack_Card', tier: 9 },
		{ family: 'Bleeding_Card', tier: 3 },
		{ family: 'Fire_Card', tier: 1 },
		{ family: 'Water_Card', tier: 2 },
	];
	assert.deepEqual(discoverArtCatalog(files).selectable, expected);
	// Reversed order yields the identical catalog.
	assert.deepEqual(discoverArtCatalog([...files].reverse()).selectable, expected);
});

test('discovery of an empty or foreign list yields an empty catalog', () => {
	assert.deepEqual(discoverArtCatalog([]), { selectable: [], entries: [], hasCardBack: false, specialFamilies: [] });
	assert.deepEqual(discoverArtCatalog(['nope.png', 'Back_Card_emblem_text_panel.png']).selectable, []);
});

test('identifiers are path-independent and round-trip', () => {
	assert.equal(artIdentifier('Attack_Card', 1), 'Attack_Card_1');
	assert.equal(artIdentifier('Water_Card', 12), 'Water_Card_12');
	assert.deepEqual(parseArtIdentifier('Attack_Card_1'), { family: 'Attack_Card', tier: 1 });
	assert.equal(parseArtIdentifier('nonsense'), null);
	assert.equal(parseArtIdentifier('Attack_Card_0x'), null);
});

test('identifier normalization is shared by filename parsing and identifier parsing', () => {
	const parsed = parseArtFilename('Attack_Card_1_emblem_text_panel.png');
	if (!parsed || parsed.kind !== 'variant') throw new Error('expected variant');
	assert.equal(artIdentifier(parsed.family, parsed.tier), 'Attack_Card_1');
});

test('URL builders produce canonical, path-safe URLs', () => {
	assert.equal(
		variantUrl('Attack_Card', 1, 'emblem'),
		'/art/base_cards/cut/Attack_Card_1_emblem_text_panel.png',
	);
	assert.equal(
		variantUrl('Attack_Card', 1, 'hover'),
		'/art/base_cards/cut/Attack_Card_1_text_panel.png',
	);
	assert.equal(cardBackUrl(), '/art/base_cards/cut/Back_Card_emblem_text_panel.png');
	assert.equal(variantFilename('Attack_Card', 2, 'hover'), 'Attack_Card_2_text_panel.png');
	assert.equal(ART_URL_PREFIX, '/art/base_cards/cut/');
	assert.equal(CARD_BACK_FAMILY, 'Back_Card');
});

test('URL builders reject path-unsafe families instead of building URLs', () => {
	assert.equal(variantUrl('../etc/passwd', 1, 'emblem'), null);
	const safe = variantUrl('Attack_Card', 1, 'emblem');
	assert.equal(safe !== null && safe.startsWith('/art/'), true);
	assert.equal(variantUrl('a/b', 1, 'emblem'), null);
	assert.equal(variantUrl('', 1, 'emblem'), null);
});

test('classImageUrl points portrait filenames at the portraits URL, and returns null otherwise so the placeholder shows without a request', () => {
	assert.equal(classImageUrl(undefined), null);
	assert.equal(classImageUrl(''), null);
	assert.equal(classImageUrl('../ork1.jpg'), null);
	assert.equal(classImageUrl('a:b.png'), null);
	assert.equal(classImageUrl('notes.txt'), null);
	assert.equal(classImageUrl('ork1.jpg'), `${PORTRAIT_URL_PREFIX}ork1.jpg`);
	assert.equal(classImageUrl('warden.PNG'), `${PORTRAIT_URL_PREFIX}warden.PNG`);
	assert.equal(classImageUrl('zepsuty elf.jpg'), `${PORTRAIT_URL_PREFIX}zepsuty%20elf.jpg`);
});

test('portrait URLs round-trip to NFC filenames, and unsafe ones resolve to null', () => {
	for (const name of ['ork1.jpg', 'zepsuty elf.jpg', 'Obłąkany Wojownik.jpg', 'rabuś.jpg']) {
		assert.equal(portraitUrlToFilename(classImageUrl(name)!), name);
	}
	// The mount-stripped dev form, and a decomposed (NFD) request, resolve too.
	assert.equal(portraitUrlToFilename('/portraits/ork1.jpg'), 'ork1.jpg');
	assert.equal(portraitUrlToFilename(`/portraits/${encodeURIComponent('rabuś.jpg'.normalize('NFD'))}`), 'rabuś.jpg');
	for (const bad of ['/art/portraits/..%2Fsecret.jpg', '/art/portraits/a/b.jpg', '/art/portraits/%2e%2e.jpg', '/art/portraits/x.jpg?y', '/art/portraits/x.txt', '/art/portraits/%E0%A4%A.jpg', '/art/portraits/', '/art/other/x.jpg']) {
		assert.equal(portraitUrlToFilename(bad), null, bad);
	}
});
