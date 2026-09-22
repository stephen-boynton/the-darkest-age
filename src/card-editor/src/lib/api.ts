// Testable API logic for the card editor. All file-backed functions accept a
// configurable directory so they can be exercised against OS temp directories
// in tests — never the real content directory. Canonical card/deck saving
// lives in canonical-store.ts / canonical-deck-store.ts (tickets 01/02);
// vite.config.ts wires these into dev-server middleware.
import { readdirSync } from 'node:fs';
import { discoverArtCatalog } from '../../../content/art.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type SaveResult =
	| { status: 'saved'; id: string; hash: string }
	| { status: 'conflict'; id: string; expectedHash: string; actualHash: string }
	| { status: 'error'; id: string; error: string };

export interface ArtTuple {
	family: string;
	tier: number;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------


// Ids become filenames — reject anything that could escape the content directory.
export function isValidId(id: unknown): id is string {
	return typeof id === 'string' && id.length > 0 && !/[/\\]/.test(id) && !id.includes('..');
}

// Extracts the stale-detection hash sent by the UI (`{...doc, _hash}` wrapper).
// Returns undefined when absent/invalid so the save proceeds blind.
export function extractExpectedHash(doc: unknown): string | undefined {
	if (typeof doc !== 'object' || doc === null) return undefined;
	const hash = (doc as Record<string, unknown>)['_hash'];
	return typeof hash === 'string' && hash.length > 0 ? hash : undefined;
}

// Saving is canonical-only (ticket 01/02): cards via canonical-store.ts,
// decks via canonical-deck-store.ts — both against src/content/data/*.json.
// Art scanning delegates to the shared contract (src/content/art.ts); art
// *serving* lives in the shared asset-serving boundary
// (src/server/art-serving.ts — ticket 04), used by the dev middleware and
// the production build alike.

// ---------------------------------------------------------------------------
// Art scanning
// ---------------------------------------------------------------------------

// Art scanning is delegated to the shared, deterministic identifier contract
// (src/content/art.ts — ticket 03); this wrapper only reads the directory and
// returns [] for a missing or unreadable directory.
export function scanArtFamilies(artDir: string): ArtTuple[] {
	let entries: string[] = [];
	try {
		entries = readdirSync(artDir);
	} catch {
		return [];
	}
	return discoverArtCatalog(entries).selectable;
}
