// Asset-serving boundary (ticket 04).
//
// This is the single node-side implementation of the public art URL contract
// defined by src/content/art.ts (ADR 0002). The card editor's dev middleware
// and its production build plugin both go through this module, so development
// and production resolve identical filenames from identical URLs, and the
// build packages exactly the assets valid content references.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	cardBackFilename,
	isValidFamily,
	variantFilename,
	artUrlToFilename,
	isPortraitFilename,
	portraitContentType,
	portraitUrlToFilename,
} from '../content/art.js';

export type ServeResult =
	| { status: 200; content: Buffer; contentType: string }
	| { status: 404 };

/** The only MIME type canonical card art can have; portraits may also be JPEG. */
const PNG_MIME = 'image/png';

/**
 * Serves one canonical art file for a public URL (the full
 * `/art/base_cards/cut/...` form or the mount-stripped dev form), or one
 * class portrait for a `/art/portraits/...` URL (see `servePortrait`).
 * Path safety is delegated entirely to `artUrlToFilename`: anything it
 * rejects, or any file that does not exist under `artDir` under the exact
 * resolved canonical filename, is a defined 404 — never a filesystem read of
 * a caller-influenced path.
 */
export function serveArtFile(artDir: string, requestUrl: string): ServeResult {
	const portrait = portraitUrlToFilename(requestUrl);
	if (portrait) return servePortrait(join(artDir, PORTRAITS_SUBDIR), portrait);
	const filename = artUrlToFilename(requestUrl);
	if (!filename) return { status: 404 };
	try {
		const content = readFileSync(join(artDir, filename));
		return { status: 200, content, contentType: PNG_MIME };
	} catch {
		return { status: 404 };
	}
}

/** Class portraits live in this subdirectory of the art root. */
export const PORTRAITS_SUBDIR = 'portraits';

/**
 * Serves a portrait by exact (NFC-normalized) filename match against the
 * portraits directory listing, so a name decomposed on disk (macOS stores
 * NFD) still matches, and only a file actually listed there is ever read.
 */
function servePortrait(portraitDir: string, filename: string): ServeResult {
	const onDisk = portraitEntries(portraitDir).get(filename);
	if (!onDisk) return { status: 404 };
	try {
		return { status: 200, content: readFileSync(join(portraitDir, onDisk)), contentType: portraitContentType(filename) };
	} catch {
		return { status: 404 };
	}
}

/** NFC portrait filename → the name on disk, for every portrait file in `portraitDir`. */
function portraitEntries(portraitDir: string): Map<string, string> {
	let entries: string[];
	try {
		entries = readdirSync(portraitDir);
	} catch {
		return new Map();
	}
	const byName = new Map<string, string>();
	for (const entry of entries) {
		const name = entry.normalize('NFC');
		if (isPortraitFilename(name)) byName.set(name, entry);
	}
	return byName;
}

/** Every portrait filename under `artDir`'s portraits directory, NFC-normalized and sorted. */
export function listPortraits(artDir: string): string[] {
	return [...portraitEntries(join(artDir, PORTRAITS_SUBDIR)).keys()].sort((a, b) => a.localeCompare(b));
}

/** The portrait filenames that classes reference, NFC-normalized and sorted. */
export function referencedPortraitFilenames(
	classes: Readonly<Record<string, { smallImage?: unknown; largeImage?: unknown }>>,
): string[] {
	const files = new Set<string>();
	for (const klass of Object.values(classes)) {
		for (const image of [klass.smallImage, klass.largeImage]) {
			if (isPortraitFilename(image)) files.add(image.normalize('NFC'));
		}
	}
	return [...files].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Validates that every referenced portrait exists under `artDir`'s portraits
 * directory, returning each one's name on disk to package, or the missing ones.
 */
export function validatePortraitPackaging(
	referenced: ReadonlyArray<string>,
	artDir: string,
): { ok: true; packaged: Array<{ filename: string; onDisk: string }> } | { ok: false; missing: string[] } {
	const available = portraitEntries(join(artDir, PORTRAITS_SUBDIR));
	const missing = referenced.filter((file) => !available.has(file));
	if (missing.length > 0) return { ok: false, missing };
	return { ok: true, packaged: referenced.map((filename) => ({ filename, onDisk: available.get(filename)! })) };
}

/** Minimal art metadata shape accepted from the canonical cards catalog. */
interface ArtMetadataCarrier {
	art_family?: unknown;
	art_tier?: unknown;
}

/**
 * The canonical art files that valid content references: the emblem and
 * hover variants of every card's art family/tier, plus the card-back
 * fallback asset that presentation uses when art is missing or its metadata
 * is invalid. Pure — the result depends only on the card list.
 */
export function referencedArtFilenames(
	cards: ReadonlyArray<ArtMetadataCarrier>,
): string[] {
	const files = new Set<string>([cardBackFilename()]);
	for (const card of cards) {
		const family = typeof card.art_family === 'string' ? card.art_family : null;
		const tier = typeof card.art_tier === 'number' ? card.art_tier : null;
		if (!family || tier === null || !isValidFamily(family) || !Number.isInteger(tier) || tier < 1) continue;
		files.add(variantFilename(family, tier, 'emblem'));
		files.add(variantFilename(family, tier, 'hover'));
	}
	return [...files].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export type PackagingPlan =
	| { ok: true; packaged: string[] }
	| { ok: false; missing: string[] };

/**
 * Validates that every referenced art file exists under `artDir` (exactly,
 * by canonical filename — `copy` artifacts can neither satisfy nor break a
 * reference) and returns the deterministic, sorted list to package. A
 * missing referenced asset fails the build rather than silently depending on
 * a file that cannot be shipped.
 */
export function validateArtPackaging(referenced: ReadonlyArray<string>, artDir: string): PackagingPlan {
	let available: Set<string>;
	try {
		available = new Set(readdirSync(artDir));
	} catch {
		return { ok: false, missing: [...referenced] };
	}
	const missing = referenced.filter((file) => !available.has(file));
	if (missing.length > 0) return { ok: false, missing };
	return { ok: true, packaged: [...referenced] };
}
