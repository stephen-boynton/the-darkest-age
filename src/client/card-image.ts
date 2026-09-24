/**
 * Card art loading for canvas card views (battle-screen-konva-rendering
 * ticket 03). Resolves server-provided art metadata with the unchanged
 * `resolveCardArt`, loads an `HTMLImageElement`, and hands it over only once
 * it has loaded, so a renderer never wraps a broken image in a `Konva.Image`.
 *
 * Consistent degradation: a card without usable art metadata loads the card
 * back from the start, and an authored URL that fails to fetch/decode swaps
 * the pending load to the card back exactly once — never a loop. If the card
 * back fails too, there is no image to show.
 *
 * No Konva here: the image factory is injected so the contract is tested
 * under jsdom.
 */
import { cardBackUrl } from '../content/art.js';
import { resolveCardArt } from './card-art.js';

export interface LoadedCardImage {
	image: HTMLImageElement;
	/** True when the card back stands in for authored art. */
	fallback: boolean;
}

export function loadCardImage(metadata: unknown, createImage: () => HTMLImageElement): Promise<LoadedCardImage | null> {
	const resolved = resolveCardArt(metadata);
	const image = createImage();
	let fallback = resolved.fallback;
	return new Promise(resolve => {
		image.addEventListener('load', () => resolve({ image, fallback }), { once: true });
		image.addEventListener('error', () => {
			if (fallback) {
				resolve(null);
				return;
			}
			fallback = true;
			image.setAttribute('src', cardBackUrl());
		});
		image.setAttribute('src', resolved.faceUrl);
	});
}
