/**
 * Konva card art: the canvas equivalent of the old DOM card view's image.
 * Each node is a group holding a placeholder until `loadCardImage` hands over
 * a loaded image, which is only then wrapped in a `Konva.Image` — so a broken
 * image never reaches the canvas, and the one-shot degrade to the card back
 * happens before any `Konva.Image` exists. Loads are shared per art URL, so
 * redrawing a card neither reloads nor re-degrades its art.
 *
 * Used by the hand; reusable by any other canvas card view. Deliberately not unit-tested
 * (Konva cannot render under jsdom); the loading contract is covered by the
 * card-image tests.
 */
import Konva from 'konva';
import { resolveCardArt } from './card-art.js';
import { loadCardImage, type LoadedCardImage } from './card-image.js';
import type { Rect } from './stage-layout.js';

/** Builds a card-art node for server-provided art metadata at a rect. */
export type CardArtNodes = (metadata: unknown, rect: Rect) => Konva.Group;

export function createCardArtNodes(): CardArtNodes {
	const loads = new Map<string, Promise<LoadedCardImage | null>>();

	function load(metadata: unknown): Promise<LoadedCardImage | null> {
		const key = resolveCardArt(metadata).faceUrl;
		let pending = loads.get(key);
		if (!pending) {
			pending = loadCardImage(metadata, () => new Image());
			loads.set(key, pending);
		}
		return pending;
	}

	return (metadata, rect) => {
		const group = new Konva.Group({ ...rect, listening: false });
		group.add(new Konva.Rect({ width: rect.width, height: rect.height, cornerRadius: 4, fill: '#22222c' }));
		void load(metadata).then(loaded => {
			// The card may have been redrawn (and this node destroyed) meanwhile.
			const layer = group.getLayer();
			if (!loaded || !layer) return;
			group.add(new Konva.Image({ image: loaded.image, width: rect.width, height: rect.height, cornerRadius: 4 }));
			layer.batchDraw();
		});
		return group;
	};
}
