/**
 * Art-family identifier contract (ticket 03 / ADR 0002).
 *
 * Pure and dependency-free: this module is imported verbatim by the card
 * editor, the asset-serving boundary, and the game client, so a selected
 * family/tier resolves to the same identifier and URL everywhere. It must
 * never import node or browser APIs.
 *
 * Canonical art filenames (in `src/art/`) follow one grammar:
 *
 *   {Family}_{tier}_{emblem_text_panel|text_panel}.png   — family/tier card art
 *   {Family}_{emblem_text_panel|text_panel}.png          — special, untiered asset
 *
 * `Family` is a path-safe name (letters, digits, `_`, `-`). The canonical
 * catalog uses `{Element}_Card` families (e.g. `Attack_Card_1_emblem_text_panel.png`
 * → family `Attack_Card`, tier 1). Special assets such as the card back have
 * no tier and are exposed only through explicit named roles — never as
 * selectable family/tier art.
 *
 * Discovery is deterministic: parsing, filtering, deduplication, and sorting
 * depend only on the filename list, never on filesystem enumeration order.
 */

/** Public URL prefix under which canonical art is served (ADR 0001 alias). */
export const ART_URL_PREFIX = '/art/base_cards/cut/';

/** The family whose untiered assets act as the card back. */
export const CARD_BACK_FAMILY = 'Back_Card';

/** Presentation variant of a family/tier art pair. */
export type ArtVariantRole = 'emblem' | 'hover';

export interface ArtVariantRef {
	family: string;
	tier: number;
	role: ArtVariantRole;
}

export type ParsedArtFilename =
	| { kind: 'variant'; family: string; tier: number; role: ArtVariantRole }
	| { kind: 'cardBack' }
	| { kind: 'special'; family: string };

// ---------------------------------------------------------------------------
// Names and identifiers
// ---------------------------------------------------------------------------

/** True when `family` is a non-empty, path-safe art family name. */
export function isValidFamily(family: string): boolean {
	return family.length > 0 && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(family);
}

/**
 * Normalized, path-independent identifier for a family/tier pair, shared by
 * the editor, the serving boundary, and the client.
 */
export function artIdentifier(family: string, tier: number): string {
	if (!isValidFamily(family)) throw new Error(`Invalid art family: ${JSON.stringify(family)}`);
	if (!Number.isInteger(tier) || tier < 1) throw new Error(`Invalid art tier: ${tier}`);
	return `${family}_${tier}`;
}

/** Inverse of {@link artIdentifier}; null for anything malformed. */
export function parseArtIdentifier(identifier: string): { family: string; tier: number } | null {
	const match = identifier.match(/^(.+?)_(\d+)$/);
	if (!match) return null;
	const family = match[1]!;
	const tier = Number.parseInt(match[2]!, 10);
	if (!isValidFamily(family) || tier < 1) return null;
	return { family, tier };
}

// ---------------------------------------------------------------------------
// Filename parsing
// ---------------------------------------------------------------------------

/** Variant suffixes: card face/emblem and hover/text panel. */
const VARIANT_SUFFIXES: ReadonlyArray<readonly [string, ArtVariantRole]> = [
	['emblem_text_panel', 'emblem'],
	['text_panel', 'hover'],
];

/**
 * Parses a canonical art filename. Returns null for anything that is not
 * canonical art: `copy` artifacts, arbitrary PNGs, malformed names, and
 * non-png files. Special untiered assets parse to explicit roles (the card
 * back) or `{ kind: 'special' }` — never to a selectable family/tier.
 */
export function parseArtFilename(filename: string): ParsedArtFilename | null {
	if (filename.includes('/') || filename.includes('\\')) return null;
	if (!filename.endsWith('.png')) return null;
	if (/ copy/i.test(filename)) return null; // duplicate artifacts are never art
	const base = filename.slice(0, -4);
	for (const [suffix, role] of VARIANT_SUFFIXES) {
		const match = base.match(new RegExp(`^(.+?)_(\\d+)_${suffix}$`));
		if (match) {
			const family = match[1]!;
			const tier = Number.parseInt(match[2]!, 10);
			if (!isValidFamily(family) || tier < 1) return null;
			return { kind: 'variant', family, tier, role };
		}
	}
	// Untiered special asset: {Family}_{suffix}
	for (const [suffix] of VARIANT_SUFFIXES) {
		const match = base.match(new RegExp(`^(.+)_${suffix}$`));
		if (match) {
			const family = match[1]!;
			if (!isValidFamily(family)) return null;
			return family === CARD_BACK_FAMILY ? { kind: 'cardBack' } : { kind: 'special', family };
		}
	}
	return null;
}

// ---------------------------------------------------------------------------
// Filename and URL builders
// ---------------------------------------------------------------------------

/** Canonical filename for a family/tier variant (e.g. `Attack_Card_1_emblem_text_panel.png`). */
export function variantFilename(family: string, tier: number, role: ArtVariantRole): string {
	const suffix = VARIANT_SUFFIXES.find(([, r]) => r === role)![0];
	return `${artIdentifier(family, tier)}_${suffix}.png`;
}

/**
 * Public URL for a family/tier variant, or null when the family is not
 * path-safe (callers fall back to the card back rather than building a
 * broken or unsafe URL).
 */
export function variantUrl(family: string, tier: number, role: ArtVariantRole): string | null {
	if (!isValidFamily(family) || !Number.isInteger(tier) || tier < 1) return null;
	return `${ART_URL_PREFIX}${variantFilename(family, tier, role)}`;
}

/** Canonical filename for the card-back special asset. */
export function cardBackFilename(): string {
	return `${CARD_BACK_FAMILY}_emblem_text_panel.png`;
}

/** Public URL for the card-back special asset. */
export function cardBackUrl(): string {
	return `${ART_URL_PREFIX}${cardBackFilename()}`;
}

// ---------------------------------------------------------------------------
// URL contract: public URL → canonical filename (ticket 04)
// ---------------------------------------------------------------------------

/**
 * Resolves a public art URL onto the canonical art filename it must serve.
 * This is the whole path-safety contract in one pure function: it accepts
 * only the public prefix ({@link ART_URL_PREFIX}) or the mount-stripped
 * `/base_cards/cut/` form the dev middleware sees, requires the remainder
 * to be a single canonical art filename, and returns null — never a guess —
 * for traversal attempts, absolute-path tricks, encoded segments,
 * subdirectories, unsupported extensions, unknown files, `copy` artifacts,
 * and other non-canonical names. Serving reads only files named by this
 * function, so no filesystem enumeration can influence what a URL resolves
 * to (duplicate `copy` files are invisible to it).
 */
export function artUrlToFilename(requestUrl: string): string | null {
	if (!requestUrl.startsWith('/')) return null;
	const publicPath = requestUrl.startsWith(ART_URL_PREFIX)
		? requestUrl
		: requestUrl.startsWith('/base_cards/cut/')
			? `${ART_URL_PREFIX}${requestUrl.slice('/base_cards/cut/'.length)}`
			: null;
	if (!publicPath) return null;
	// No queries, fragments, or encoded separators; decode must not change the name.
	if (/[?#\\%]/.test(publicPath)) return null;
	let filename: string;
	try {
		filename = decodeURIComponent(publicPath.slice(ART_URL_PREFIX.length));
	} catch {
		return null;
	}
	if (filename === '' || filename !== decodeURIComponent(filename) || /[\\/:]/.test(filename)) return null;
	return parseArtFilename(filename) !== null && filename.endsWith('.png') ? filename : null;
}

// ---------------------------------------------------------------------------
// Portrait contract: class images
// ---------------------------------------------------------------------------

/** Public URL prefix for class portraits, served from `src/art/portraits/`. */
export const PORTRAIT_URL_PREFIX = '/art/portraits/';

/** Extensions a portrait may have, lower-cased. */
const PORTRAIT_EXTENSIONS = ['.jpg', '.jpeg', '.png'] as const;

/**
 * True when `filename` can name a portrait: a single path-safe filename (no
 * separators, `..`, `:` or control characters) with an image extension.
 * Names may hold spaces and non-ASCII letters, since the portraits do.
 * Whether the file exists is not checked here.
 */
export function isPortraitFilename(filename: unknown): filename is string {
	if (typeof filename !== 'string') return false;
	const lower = filename.toLowerCase();
	const ext = PORTRAIT_EXTENSIONS.find((e) => lower.endsWith(e));
	return ext !== undefined
		&& filename.length > ext.length
		&& filename.trim() === filename
		&& !/[\\/:]/.test(filename)
		&& !/\p{Cc}/u.test(filename)
		&& !filename.includes('..');
}

/** The MIME type a portrait filename is served as. */
export function portraitContentType(filename: string): string {
	return filename.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
}

/**
 * Resolves a public portrait URL (the full `/art/portraits/...` form or the
 * mount-stripped `/portraits/...` dev form) onto the portrait filename it
 * names, NFC-normalized, or null for anything that is not a single safe
 * portrait filename: traversal, encoded separators, queries, subdirectories.
 */
export function portraitUrlToFilename(requestUrl: string): string | null {
	const encoded = requestUrl.startsWith(PORTRAIT_URL_PREFIX)
		? requestUrl.slice(PORTRAIT_URL_PREFIX.length)
		: requestUrl.startsWith('/portraits/')
			? requestUrl.slice('/portraits/'.length)
			: null;
	if (encoded === null || /[?#/\\]/.test(encoded)) return null;
	let filename: string;
	try {
		filename = decodeURIComponent(encoded).normalize('NFC');
	} catch {
		return null;
	}
	return isPortraitFilename(filename) ? filename : null;
}

/**
 * The public URL of a class image, or `null` when there is none to request:
 * the filename is absent or is not a portrait filename. A `null` means the
 * renderer draws the class placeholder straight away; a portrait that is
 * named but missing falls back to it on the load error.
 */
export function classImageUrl(filename: string | undefined): string | null {
	if (!isPortraitFilename(filename)) return null;
	return `${PORTRAIT_URL_PREFIX}${encodeURIComponent(filename.normalize('NFC'))}`;
}

// ---------------------------------------------------------------------------
// Deterministic discovery
// ---------------------------------------------------------------------------

export interface ArtCatalogEntry {
	family: string;
	tier: number;
	/** Card face/emblem asset present — makes the entry selectable base art. */
	hasEmblem: boolean;
	/** Hover/text-panel asset present. */
	hasHover: boolean;
}

export interface ArtCatalog {
	/** Selectable base card art: family/tier entries that have an emblem. Sorted. */
	selectable: Array<{ family: string; tier: number }>;
	/** All discovered family/tier entries (including hover-only). Sorted. */
	entries: ArtCatalogEntry[];
	/** The card-back special asset is present. */
	hasCardBack: boolean;
	/** Untiered special families other than the card back, sorted. */
	specialFamilies: string[];
}

/**
 * Deterministically turns a list of art filenames into a catalog. The result
 * depends only on the list contents, never on enumeration order: duplicates
 * and `copy` artifacts collapse, hover-only files are kept in `entries` but
 * excluded from `selectable`, and special assets are reported through their
 * named roles. Sorting is by code-unit order of family, then tier.
 */
export function discoverArtCatalog(filenames: readonly string[]): ArtCatalog {
	const tiers = new Map<string, ArtCatalogEntry>();
	const cardBackFamilies = new Set<string>();
	const specials = new Set<string>();
	for (const filename of filenames) {
		const parsed = parseArtFilename(filename);
		if (!parsed) continue;
		if (parsed.kind === 'variant') {
			const key = `${parsed.family}_${parsed.tier}`;
			const entry = tiers.get(key) ?? {
				family: parsed.family,
				tier: parsed.tier,
				hasEmblem: false,
				hasHover: false,
			};
			if (parsed.role === 'emblem') entry.hasEmblem = true;
			else entry.hasHover = true;
			tiers.set(key, entry);
		} else if (parsed.kind === 'cardBack') {
			cardBackFamilies.add(CARD_BACK_FAMILY);
		} else {
			specials.add(parsed.family);
		}
	}
	const entries = [...tiers.values()].sort(
		(a, b) => (a.family < b.family ? -1 : a.family > b.family ? 1 : a.tier - b.tier),
	);
	return {
		selectable: entries.filter((e) => e.hasEmblem).map((e) => ({ family: e.family, tier: e.tier })),
		entries,
		hasCardBack: cardBackFamilies.size > 0,
		specialFamilies: [...specials].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
	};
}
