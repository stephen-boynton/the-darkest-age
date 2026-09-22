// Art URL helpers for the card editor UI, built on the shared art-family
// identifier contract (src/content/art.ts — ticket 03) so the editor and the
// game client resolve identical URLs for the same family/tier.
import { cardBackUrl, variantUrl } from '../../../../src/content/art.js';

/** Fallback card image when a card has no art family. */
export const CARD_BACK_URL = cardBackUrl();

export function emblemUrl(family: string, tier: number): string {
	return variantUrl(family, tier, 'emblem') ?? CARD_BACK_URL;
}

export function hoverUrl(family: string, tier: number): string {
	return variantUrl(family, tier, 'hover') ?? CARD_BACK_URL;
}

/** Thumbnail URL for a card definition, falling back to the card back. */
export function cardThumbUrl(
	card?: { art_family?: string; art_tier?: number } | null
): string {
	return card?.art_family ? emblemUrl(card.art_family, card.art_tier ?? 1) : CARD_BACK_URL;
}
