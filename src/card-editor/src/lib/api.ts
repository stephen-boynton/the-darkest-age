// Testable API logic for the card editor. All file-backed functions accept a
// configurable directory so they can be exercised against OS temp directories
// in tests — never the real content directory. Canonical card/deck saving
// lives in canonical-store.ts / canonical-deck-store.ts (tickets 01/02);
// vite.config.ts wires these into dev-server middleware.
import { readdirSync, readFileSync } from 'node:fs';
import { join, extname, parse } from 'node:path';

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
// This module keeps art scanning/serve helpers only.

// ---------------------------------------------------------------------------
// Art scanning
// ---------------------------------------------------------------------------

export function scanArtFamilies(artDir: string): ArtTuple[] {
	const tuples: ArtTuple[] = [];
	let entries: string[] = [];
	try {
		entries = readdirSync(artDir);
	} catch {
		return [];
	}
	for (const f of entries) {
		if (!f.endsWith('_emblem_text_panel.png') || f.includes(' copy')) continue;
		const name = parse(f).name; // e.g. "Attack_Card_1_emblem_text_panel"
		const match = name.match(/^(.*?)_(\d+)_emblem_text_panel$/);
		if (!match) continue;
		tuples.push({ family: match[1]!, tier: parseInt(match[2]!, 10) });
	}
	// Deduplicate by family+tier, then sort by family then tier.
	const seen = new Set<string>();
	const unique = tuples.filter((t) => {
		const key = t.family + '_' + t.tier;
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
	unique.sort((a, b) => a.family.localeCompare(b.family) || a.tier - b.tier);
	return unique;
}

// ---------------------------------------------------------------------------
// Static art file serving (used by the /art/ middleware)
// ---------------------------------------------------------------------------

const MIME: Record<string, string> = {
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.svg': 'image/svg+xml',
	'.json': 'application/json',
};

export function readArtFile(repoRoot: string, url: string): { content: Buffer; contentType: string } | null {
	// Connect strips the prefix: /art/foo.png arrives as /foo.png
	let relative = 'art/' + url.replace(/^\//, '');
	// Temporary migration alias (ticket 01): legacy URLs under
	// art/base_cards/cut/ map onto the canonical src/art/ directory.
	relative = relative.replace(/^art\/base_cards\/cut\//, 'src/art/');
	const abs = join(repoRoot, relative);
	// Guard against path traversal outside the canonical/legacy art roots
	if (!abs.startsWith(join(repoRoot, 'src/art')) && !abs.startsWith(join(repoRoot, 'art'))) return null;
	try {
		const content = readFileSync(abs);
		return { content, contentType: MIME[extname(abs).toLowerCase()] || 'application/octet-stream' };
	} catch {
		return null;
	}
}
