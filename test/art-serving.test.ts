// Ticket 04: asset-serving boundary — path-safe URLs, dev/prod parity, fallbacks.
// The pure URL contract lives in src/content/art.ts (shared verbatim by the
// dev middleware, the production build, and any future server); the node
// serving/packaging layer lives in src/server/art-serving.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
	ART_URL_PREFIX,
	CARD_BACK_FAMILY,
	cardBackFilename,
	cardBackUrl,
	variantFilename,
	artUrlToFilename,
	classImageUrl,
} from '../src/content/art.js';
import {
	serveArtFile,
	referencedArtFilenames,
	validateArtPackaging,
	listPortraits,
	referencedPortraitFilenames,
	validatePortraitPackaging,
} from '../src/server/art-serving.js';

const ART = 'base_cards/cut';
const url = (filename: string) => `${ART_URL_PREFIX}${filename}`;

// ---------------------------------------------------------------------------
// Pure URL → canonical filename resolution
// ---------------------------------------------------------------------------

test('resolves canonical public URLs to canonical filenames', () => {
	assert.equal(artUrlToFilename(url('Attack_Card_1_emblem_text_panel.png')), 'Attack_Card_1_emblem_text_panel.png');
	// The dev middleware sees the mount-stripped variant of the same URL.
	assert.equal(artUrlToFilename(`/${ART}/Attack_Card_1_text_panel.png`), 'Attack_Card_1_text_panel.png');
	assert.equal(artUrlToFilename(cardBackUrl()), cardBackFilename());
});

test('rejects traversal, absolute-path tricks, and non-art URLs', () => {
	const bad = [
		url('../package.json'),
		url('%2e%2e/package.json'),
		url('..%2fpackage.json'),
		`/${ART}/../../package.json`,
		`/${ART}/Attack_Card_1_emblem_text_panel.png/evil.png`,
		`/art/base_cards/cut/..%2f..%2fsecret.png`,
		`/art/base_cards/other/Attack_Card_1_emblem_text_panel.png`,
		'/art/package.json',
		'//etc/passwd',
		url('C:evil.png'),
		url('Attack_Card_1_emblem_text_panel.png%00.png'),
		'/not-art/Attack_Card_1_emblem_text_panel.png',
	];
	for (const candidate of bad) {
		assert.equal(artUrlToFilename(candidate), null, JSON.stringify(candidate));
	}
});

test('resolves tier-10 and multi-digit art, whose names contain zeroes', () => {
	assert.equal(artUrlToFilename(url('Attack_Card_10_emblem_text_panel.png')), 'Attack_Card_10_emblem_text_panel.png');
	assert.equal(artUrlToFilename(url('Fire0_Card_20_text_panel.png')), 'Fire0_Card_20_text_panel.png');
});

test('rejects unknown files, unsupported extensions, and non-canonical names', () => {
	const bad = [
		url('random.png'), // arbitrary PNG, not canonical art
		url('Attack_Card_1_emblem_text_panel.jpg'),
		url('Attack_Card_1 copy_emblem_text_panel.png'), // duplicate artifact is never art
		url('Attack_Card_1_emblem_text_panel.png copy.png'),
		url('Not_A_Real_Thing.png'),
		url(''),
		url('.png'),
	];
	for (const candidate of bad) {
		assert.equal(artUrlToFilename(candidate), null, JSON.stringify(candidate));
	}
});

test('resolution is deterministic: decode form equals raw form for plain names', () => {
	assert.equal(artUrlToFilename(url('Fire_Card_3_hover_filename_x.png')), null);
	assert.equal(artUrlToFilename(url('Fire_Card_3_text_panel.png')), 'Fire_Card_3_text_panel.png');
});

// ---------------------------------------------------------------------------
// Node serving layer
// ---------------------------------------------------------------------------

const makeArtDir = (): string => {
	const root = mkdtempSync(join(tmpdir(), 'art-serving-'));
	writeFileSync(join(root, 'Attack_Card_1_emblem_text_panel.png'), 'EMBLEM-1');
	writeFileSync(join(root, 'Attack_Card_1_text_panel.png'), 'HOVER-1');
	writeFileSync(join(root, 'Back_Card_emblem_text_panel.png'), 'CARD-BACK');
	// Duplicates and noise that must never be servable nor change resolution.
	writeFileSync(join(root, 'Attack_Card_1 copy_emblem_text_panel.png'), 'DUPLICATE');
	writeFileSync(join(root, 'random.png'), 'NOT-ART');
	writeFileSync(join(root, 'package.json'), '{}');
	writeFileSync(join(root, 'notes.txt'), 'txt');
	return root;
};

test('serves canonical art with correct status and MIME type', () => {
	const dir = makeArtDir();
	try {
		const ok = serveArtFile(dir, url('Attack_Card_1_emblem_text_panel.png'));
		assert.ok(ok.status === 200);
		if (ok.status !== 200) return;
		assert.equal(ok.contentType, 'image/png');
		assert.equal(ok.content.toString(), 'EMBLEM-1');
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('unknown files, traversal, duplicates, and unsupported extensions get defined not-found', () => {
	const dir = makeArtDir();
	try {
		const bad = [
			url('Attack_Card_1 copy_emblem_text_panel.png'),
			url('random.png'),
			url('notes.txt'),
			url('../package.json'),
			url('Definitely_Missing_1_emblem_text_panel.png'),
		];
		for (const candidate of bad) {
			const result = serveArtFile(dir, candidate);
			assert.equal(result.status, 404, candidate);
			assert.equal('contentType' in result, false);
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('adding a copy file cannot change which art an identifier resolves to', () => {
	const dir = makeArtDir();
	try {
		const before = serveArtFile(dir, url('Attack_Card_1_emblem_text_panel.png'));
		assert.ok(before.status === 200);
		if (before.status !== 200) return;
		// A hostile duplicate with different bytes exists on disk…
		assert.equal(serveArtFile(dir, url('Attack_Card_1 copy_emblem_text_panel.png')).status, 404);
		// …but the canonical URL keeps resolving to the original bytes.
		const after = serveArtFile(dir, url('Attack_Card_1_emblem_text_panel.png'));
		assert.ok(after.status === 200);
		if (after.status !== 200) return;
		assert.equal(after.content.toString(), before.content.toString());
		assert.equal(after.content.toString(), 'EMBLEM-1');
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

// ---------------------------------------------------------------------------
// Dev/prod parity and build packaging
// ---------------------------------------------------------------------------

test('dev serving and production packaging resolve the same URL contract', () => {
	// Same URL → same filename → served bytes in dev, packaged bytes in prod.
	const back = cardBackUrl();
	const emblem = url(variantFilename('Attack_Card', 1, 'emblem'));
	assert.equal(artUrlToFilename(back), cardBackFilename());
	assert.equal(artUrlToFilename(emblem), 'Attack_Card_1_emblem_text_panel.png');
	assert.ok(ART_URL_PREFIX.startsWith('/art/'));
});

test('referenced art covers card metadata plus the card-back fallback', () => {
	const cards = [
		{ id: 'a', art_family: 'Attack_Card', art_tier: 1 },
		{ id: 'b' },
		{ id: 'c', art_family: 'not a family!', art_tier: 1 }, // invalid metadata → falls back, not referenced
	];
	const files = referencedArtFilenames(cards);
	assert.ok(files.includes(cardBackFilename()));
	assert.ok(files.includes(variantFilename('Attack_Card', 1, 'emblem')));
	assert.ok(files.includes(variantFilename('Attack_Card', 1, 'hover')));
	// Deterministic and duplicate-free.
	assert.deepEqual([...files].sort(), [...new Set(files)].sort());
});

test('packaging validation succeeds when every referenced asset exists', () => {
	const dir = makeArtDir();
	try {
		const result = validateArtPackaging(referencedArtFilenames([{ art_family: 'Attack_Card', art_tier: 1 }]), dir);
		assert.equal(result.ok, true);
		if (result.ok) assert.ok(result.packaged.includes('Attack_Card_1_emblem_text_panel.png'));
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('packaging validation fails, listing the missing referenced assets', () => {
	const dir = mkdtempSync(join(tmpdir(), 'art-serving-partial-'));
	try {
		writeFileSync(join(dir, cardBackFilename()), 'CARD-BACK');
		const result = validateArtPackaging(
			referencedArtFilenames([{ art_family: 'Attack_Card', art_tier: 1 }]),
			dir,
		);
		assert.equal(result.ok, false);
		if (!result.ok) {
			assert.ok(result.missing.includes('Attack_Card_1_emblem_text_panel.png'));
			assert.ok(result.missing.includes('Attack_Card_1_text_panel.png'));
			assert.ok(!result.missing.includes(cardBackFilename()));
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('card back fallback resolves from the canonical art root in dev and prod contract', () => {
	assert.equal(CARD_BACK_FAMILY, 'Back_Card');
	const dir = makeArtDir();
	try {
		const served = serveArtFile(dir, cardBackUrl());
		assert.ok(served.status === 200);
		if (served.status !== 200) return;
		assert.equal(served.content.toString(), 'CARD-BACK');
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

// ---------------------------------------------------------------------------
// Class portraits (src/art/portraits/)
// ---------------------------------------------------------------------------

const makePortraitArtDir = (): string => {
	const root = makeArtDir();
	mkdirSync(join(root, 'portraits'));
	writeFileSync(join(root, 'portraits', 'ork1.jpg'), 'ORK');
	writeFileSync(join(root, 'portraits', 'warden.png'), 'WARDEN');
	// Stored decomposed, as macOS does; requested and listed composed.
	writeFileSync(join(root, 'portraits', 'rabuś.jpg'.normalize('NFD')), 'RABUS');
	writeFileSync(join(root, 'portraits', 'notes.txt'), 'txt');
	writeFileSync(join(root, 'secret.jpg'), 'SECRET');
	return root;
};

test('serves portraits by their class image URL, as JPEG or PNG', () => {
	const dir = makePortraitArtDir();
	try {
		for (const [name, type, body] of [['ork1.jpg', 'image/jpeg', 'ORK'], ['warden.png', 'image/png', 'WARDEN'], ['rabuś.jpg', 'image/jpeg', 'RABUS']]) {
			const served = serveArtFile(dir, classImageUrl(name)!);
			assert.ok(served.status === 200, name);
			if (served.status !== 200) return;
			assert.equal(served.contentType, type);
			assert.equal(served.content.toString(), body);
		}
		// The dev middleware sees the mount-stripped form.
		assert.equal(serveArtFile(dir, '/portraits/ork1.jpg').status, 200);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('missing portraits, non-images, and traversal out of the portraits directory are not found', () => {
	const dir = makePortraitArtDir();
	try {
		for (const candidate of ['/art/portraits/missing.jpg', '/art/portraits/notes.txt', '/art/portraits/..%2Fsecret.jpg', '/art/portraits/../secret.jpg']) {
			assert.equal(serveArtFile(dir, candidate).status, 404, candidate);
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('portrait listing is every image in the portraits directory, composed and sorted', () => {
	const dir = makePortraitArtDir();
	try {
		assert.deepEqual(listPortraits(dir), ['ork1.jpg', 'rabuś.jpg', 'warden.png']);
		assert.deepEqual(listPortraits(join(dir, 'nowhere')), []);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('portrait packaging covers every class image and fails on a missing one', () => {
	const dir = makePortraitArtDir();
	try {
		const referenced = referencedPortraitFilenames({
			a: { smallImage: 'ork1.jpg', largeImage: 'rabuś.jpg' },
			b: { smallImage: 'ork1.jpg' },
			c: {},
		});
		assert.deepEqual(referenced, ['ork1.jpg', 'rabuś.jpg']);
		const ok = validatePortraitPackaging(referenced, dir);
		assert.ok(ok.ok);
		if (ok.ok) assert.deepEqual(ok.packaged.map((p) => p.filename), referenced);
		assert.deepEqual(validatePortraitPackaging(['ork1.jpg', 'gone.jpg'], dir), { ok: false, missing: ['gone.jpg'] });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
