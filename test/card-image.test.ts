// Card art loading for the Konva battle stage (battle-screen-konva-rendering
// ticket 03). The loader resolves art with the unchanged card-art resolver,
// loads an HTMLImageElement, and only hands it over once loaded, so the stage
// never wraps a broken image in a Konva.Image. jsdom fetches nothing, so the
// tests dispatch the image's load/error events by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { ART_URL_PREFIX, cardBackUrl } from '../src/content/art.js';
import { loadCardImage, type LoadedCardImage } from '../src/client/card-image.js';

const win = new JSDOM().window;
const CARD_BACK = cardBackUrl();
const FACE = `${ART_URL_PREFIX}Fire_Card_3_emblem_text_panel.png`;

/** Starts a load and exposes the pending image so the test can fire its events. */
function startLoad(metadata: unknown): { image: HTMLImageElement; result: Promise<LoadedCardImage | null> } {
	let image: HTMLImageElement | undefined;
	const result = loadCardImage(metadata, () => (image = win.document.createElement('img')));
	return { image: image!, result };
}

const fire = (image: HTMLImageElement, type: 'load' | 'error'): void => {
	image.dispatchEvent(new win.Event(type));
};

test('authored art loads its face URL and is handed over only once loaded', async () => {
	const { image, result } = startLoad({ art_family: 'Fire_Card', art_tier: 3 });
	assert.equal(image.getAttribute('src'), FACE);
	fire(image, 'load');
	assert.deepEqual(await result, { image, fallback: false });
});

test('a card without usable art metadata loads the card back from the start', async () => {
	const { image, result } = startLoad(undefined);
	assert.equal(image.getAttribute('src'), CARD_BACK);
	fire(image, 'load');
	assert.deepEqual(await result, { image, fallback: true });
});

test('a face URL that fails to load degrades to the card back before handing over', async () => {
	const { image, result } = startLoad({ art_family: 'Fire_Card', art_tier: 3 });
	fire(image, 'error');
	assert.equal(image.getAttribute('src'), CARD_BACK);
	fire(image, 'load');
	assert.deepEqual(await result, { image, fallback: true });
});

test('the card back failing too gives no image rather than retrying', async () => {
	const { image, result } = startLoad({ art_family: 'Fire_Card', art_tier: 3 });
	fire(image, 'error');
	fire(image, 'error');
	assert.equal(image.getAttribute('src'), CARD_BACK);
	assert.equal(await result, null);
});
