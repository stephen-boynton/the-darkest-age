/**
 * Client card-art presentation seam (ticket 05) — accessible DOM card views.
 *
 * Builds card elements for the hand and other card views from server-provided
 * card metadata plus resolved art URLs (see `card-art.ts`). Presentation only:
 * no rules resolver, no filesystem, no invented card definitions.
 *
 * Consistent degradation: a card without usable art metadata renders the card
 * back from the start, and a card whose authored asset fails to load at
 * runtime swaps to the card back exactly once — the page never keeps a broken
 * image. The document is injected so component tests run headless under
 * node:test with jsdom.
 */
import { cardBackUrl } from '../content/art.js';
import { resolveCardArt } from './card-art.js';

/** The card fields the card view needs from the server's card metadata. */
export interface CardViewCard {
	id: string;
	name: string;
}

export interface CardElementOptions {
	card: CardViewCard;
	/** Server-provided art metadata for this card, if any. */
	art?: unknown;
}

/**
 * Builds one card element: a named button containing the card image, ready
 * for selection by the hand/input layer. `data-art` is `authored` when the
 * authored asset is shown and `fallback` when the card back stands in.
 */
export function createCardElement(doc: Document, options: CardElementOptions): HTMLButtonElement {
	const { card, art } = options;
	const resolved = resolveCardArt(art);

	const button = doc.createElement('button');
	button.type = 'button';
	button.className = 'game-card';
	button.dataset.cardId = card.id;
	button.dataset.art = resolved.fallback ? 'fallback' : 'authored';
	button.setAttribute('aria-label', card.name);

	const img = doc.createElement('img');
	img.setAttribute('src', resolved.faceUrl);
	img.setAttribute('alt', card.name);
	img.dataset.role = 'emblem';
	if (!resolved.fallback) img.dataset.hoverSrc = resolved.hoverUrl;
	img.addEventListener('error', () => {
		// Degrade consistently: swap to the card back exactly once, never loop.
		if (img.dataset.fallback === 'true') return;
		img.dataset.fallback = 'true';
		delete img.dataset.hoverSrc;
		img.setAttribute('src', cardBackUrl());
		button.dataset.art = 'fallback';
	}, { once: true });

	const label = doc.createElement('span');
	label.className = 'game-card-name';
	label.textContent = card.name;

	button.append(img, label);
	return button;
}

/**
 * Builds the hand list: one list item per server-provided card, in hand
 * order. Re-render after a server view commit by replacing the list contents
 * with a freshly built hand.
 */
export function createHandElement(
	doc: Document,
	cards: ReadonlyArray<CardElementOptions>,
): HTMLUListElement {
	const hand = doc.createElement('ul');
	hand.setAttribute('role', 'list');
	hand.setAttribute('aria-label', 'Hand');
	for (const options of cards) {
		const item = doc.createElement('li');
		item.append(createCardElement(doc, options));
		hand.append(item);
	}
	return hand;
}
