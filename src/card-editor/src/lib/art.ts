// Shared art URL helpers for the card editor UI.

/** Fallback card image when a card has no art family. */
export const CARD_BACK_URL = '/art/base_cards/cut/Back_Card_emblem_text_panel.png';

export function emblemUrl(family: string, tier: number): string {
	return `/art/base_cards/cut/${family}_${tier}_emblem_text_panel.png`;
}

export function hoverUrl(family: string, tier: number): string {
	return `/art/base_cards/cut/${family}_${tier}_text_panel.png`;
}

/** Thumbnail URL for a card definition, falling back to the card back. */
export function cardThumbUrl(
	card?: { art_family?: string; art_tier?: number } | null
): string {
	return card?.art_family ? emblemUrl(card.art_family, card.art_tier ?? 1) : CARD_BACK_URL;
}
