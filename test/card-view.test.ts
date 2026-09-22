// Ticket 05: client card-art presentation seam (accessible DOM card views).
//
// Card views render server-provided card metadata plus resolved art URLs only
// (src/client/card-art.ts over the shared src/content/art.ts contract). A
// missing authored asset degrades to the card back at runtime without ever
// leaving a broken image in the document. The component factory takes the
// document as a parameter so component tests run headless under node:test
// with jsdom.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { ART_URL_PREFIX, cardBackUrl } from '../src/content/art.js';
import { createCardElement, createHandElement } from '../src/client/card-view.js';

const doc = new JSDOM().window.document;
const CARD_BACK = cardBackUrl();
const FACE = (family: string, tier: number) =>
	`${ART_URL_PREFIX}${family}_${tier}_emblem_text_panel.png`;
const HOVER = (family: string, tier: number) =>
	`${ART_URL_PREFIX}${family}_${tier}_text_panel.png`;
const CARD = { id: 'attack', name: 'Attack' } as const;

test('card with a valid selected asset shows authored art with accessible name', () => {
	const el = createCardElement(doc, {
		card: CARD,
		art: { art_family: 'Fire_Card', art_tier: 3 },
	});
	assert.equal(el.tagName, 'BUTTON');
	assert.equal(el.dataset.cardId, 'attack');
	assert.equal(el.dataset.art, 'authored');
	const img = el.querySelector('img')!;
	assert.ok(img, 'card renders an image');
	assert.equal(img.getAttribute('src'), FACE('Fire_Card', 3));
	assert.equal(img.getAttribute('alt'), 'Attack');
	assert.equal(img.dataset.role, 'emblem');
	// Accessible name of the control comes from the card name text.
	assert.match(el.textContent ?? '', /Attack/);
	assert.equal(el.getAttribute('aria-label'), 'Attack');
});

test('card with no art metadata renders the card-back fallback, not a broken image', () => {
	const el = createCardElement(doc, { card: CARD });
	assert.equal(el.dataset.art, 'fallback');
	const img = el.querySelector('img')!;
	assert.equal(img.getAttribute('src'), CARD_BACK);
	assert.equal(img.getAttribute('alt'), 'Attack');
	assert.equal(el.getAttribute('aria-label'), 'Attack');
});

test('unavailable authored asset degrades to the card back on image error, once', () => {
	const el = createCardElement(doc, {
		card: CARD,
		art: { art_family: 'Fire_Card', art_tier: 3 },
	});
	const img = el.querySelector('img')!;
	assert.equal(img.getAttribute('src'), FACE('Fire_Card', 3));

	img.dispatchEvent(new doc.defaultView!.Event('error'));
	assert.equal(img.getAttribute('src'), CARD_BACK);
	assert.equal(el.dataset.art, 'fallback');
	assert.equal(img.dataset.fallback, 'true');

	// A second failure (the card back itself missing) must not loop or churn.
	img.dispatchEvent(new doc.defaultView!.Event('error'));
	assert.equal(img.getAttribute('src'), CARD_BACK);
	assert.equal(el.dataset.art, 'fallback');
});

test('card with unusable art metadata falls back to the card back and stays usable', () => {
	const el = createCardElement(doc, {
		card: CARD,
		art: { art_family: '../evil', art_tier: 1 },
	});
	assert.equal(el.dataset.art, 'fallback');
	const img = el.querySelector('img')!;
	assert.equal(img.getAttribute('src'), CARD_BACK);
	assert.ok(img.getAttribute('src')!.startsWith(ART_URL_PREFIX));
	assert.equal(el.getAttribute('aria-label'), 'Attack');
});

test('hover and emblem variants are resolved from the same server metadata', () => {
	const el = createCardElement(doc, {
		card: CARD,
		art: { art_family: 'Heal_Card', art_tier: 2 },
	});
	const img = el.querySelector('img')!;
	assert.equal(img.dataset.role, 'emblem');
	assert.equal(img.getAttribute('src'), FACE('Heal_Card', 2));
	assert.equal(img.dataset.hoverSrc, HOVER('Heal_Card', 2));
});

test('hand view lists card elements with list semantics', () => {
	const hand = createHandElement(doc, [
		{ card: CARD, art: { art_family: 'Fire_Card', art_tier: 1 } },
		{ card: { id: 'defend', name: 'Defend' }, art: null },
	]);
	assert.equal(hand.tagName, 'UL');
	assert.equal(hand.getAttribute('aria-label'), 'Hand');
	const items = [...hand.querySelectorAll('li')];
	assert.equal(items.length, 2);
	assert.equal(hand.getAttribute('role'), 'list');
	const authored = items[0]!.querySelector('img')!;
	assert.equal(authored.getAttribute('src'), FACE('Fire_Card', 1));
	const fallback = items[1]!.querySelector('img')!;
	assert.equal(fallback.getAttribute('src'), CARD_BACK);
	assert.equal(items[1]!.querySelector('[data-card-id]')!.getAttribute('data-card-id'), 'defend');
});

test('empty hand renders a labeled, empty list', () => {
	const hand = createHandElement(doc, []);
	assert.equal(hand.tagName, 'UL');
	assert.equal(hand.getAttribute('aria-label'), 'Hand');
	assert.equal(hand.children.length, 0);
});
