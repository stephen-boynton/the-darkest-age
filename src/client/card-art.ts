/**
 * Client card-art presentation seam (ticket 05) — pure resolution half.
 *
 * Maps server-provided card metadata onto art URLs built only by the shared
 * contract in `src/content/art.ts` (ADR 0002). The seam never calls the rules
 * resolver, never touches the filesystem, and never invents card definitions
 * in the browser: authoritative card information keeps coming from the server.
 * Anything the server did not provide as usable art metadata — absent,
 * malformed, or path-unsafe — degrades to the card-back fallback, so a broken
 * or unsafe URL can never reach the page.
 *
 * Metadata is treated as untrusted: every field is validated before it may
 * influence a URL.
 */
import { artIdentifier, cardBackUrl, variantUrl } from '../content/art.js';

/** The card-back fallback is also the hover-variant fallback. */
const FALLBACK_URL = cardBackUrl();

export interface ResolvedCardArt {
	/** Normalized art identifier, or null when no authored art is usable. */
	identifier: string | null;
	/** Card face URL: the emblem variant, or the card back. */
	faceUrl: string;
	/** Hover presentation URL: the hover variant, or the card back. */
	hoverUrl: string;
	/** True when the card back stands in for authored art. */
	fallback: boolean;
}

/** The subset of card metadata that can carry art, as sent by the server. */
interface ArtMetadata {
	art_family?: unknown;
	art_tier?: unknown;
}

function readArtMetadata(metadata: unknown): { family: string; tier: number } | null {
	if (typeof metadata !== 'object' || metadata === null) return null;
	const carrier = metadata as ArtMetadata;
	const family = typeof carrier.art_family === 'string' ? carrier.art_family : '';
	const tier = typeof carrier.art_tier === 'number' ? carrier.art_tier : 1;
	// variantUrl returns null for any path-unsafe family or out-of-range tier;
	// its null is the seam's "not usable" signal — never turned into a guess.
	if (family === '' || variantUrl(family, tier, 'emblem') === null) return null;
	return { family, tier };
}

/** Resolves server-provided card metadata to presentation URLs. */
export function resolveCardArt(metadata: unknown): ResolvedCardArt {
	const art = readArtMetadata(metadata);
	if (!art) {
		return { identifier: null, faceUrl: FALLBACK_URL, hoverUrl: FALLBACK_URL, fallback: true };
	}
	return {
		identifier: artIdentifier(art.family, art.tier),
		faceUrl: variantUrl(art.family, art.tier, 'emblem') ?? FALLBACK_URL,
		hoverUrl: variantUrl(art.family, art.tier, 'hover') ?? FALLBACK_URL,
		fallback: false,
	};
}
