// Testable API logic for the card editor (deck documents + art). All
// functions accept a configurable directory so they can be exercised against
// OS temp directories in tests — never the real content directory.
// Canonical CARD saving lives in canonical-store.ts (ticket 01).
// vite.config.ts wires these into dev-server middleware.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, extname, parse } from 'node:path';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface LoadedDeck<T = unknown> {
	deck: T;
	hash: string;
}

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

function sha256(text: string): string {
	return createHash('sha256').update(text, 'utf8').digest('hex');
}

// Ids become filenames — reject anything that could escape the content directory.
export function isValidId(id: unknown): id is string {
	return typeof id === 'string' && id.length > 0 && !/[/\\]/.test(id) && !id.includes('..');
}

function listJson(dir: string): string[] {
	return readdirSync(dir).filter((f) => f.endsWith('.json'));
}

// Extracts the stale-detection hash sent by the UI (`{...doc, _hash}` wrapper).
// Returns undefined when absent/invalid so the save proceeds blind.
export function extractExpectedHash(doc: unknown): string | undefined {
	if (typeof doc !== 'object' || doc === null) return undefined;
	const hash = (doc as Record<string, unknown>)['_hash'];
	return typeof hash === 'string' && hash.length > 0 ? hash : undefined;
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

export function loadDecks(dir: string): LoadedDeck[] {
	return listJson(dir)
		.map((f) => {
			try {
				const text = readFileSync(join(dir, f), 'utf-8');
				return { deck: JSON.parse(text), hash: sha256(text) };
			} catch {
				return null;
			}
		})
		.filter(Boolean) as LoadedDeck[];
}

// ---------------------------------------------------------------------------
// Saving (tab-indented JSON + trailing newline, byte-exact).
// Canonical CARD saving lives in canonical-store.ts (ticket 01); this module
// keeps only the deck document store until ticket 02 migrates decks.
// ---------------------------------------------------------------------------

function serialize(value: unknown): string {
	return JSON.stringify(value, null, '\t') + '\n';
}

export function saveDeck(dir: string, deck: unknown, expectedHash?: string): SaveResult {
	const id = (deck as { id?: unknown })?.id;
	if (!isValidId(id)) {
		return { status: 'error', id: '', error: 'Missing or invalid deck.id' };
	}
	return saveDocument(dir, id, deck, expectedHash);
}

function saveDocument(dir: string, id: string, doc: unknown, expectedHash?: string): SaveResult {
	const path = join(dir, id + '.json');
	try {
		mkdirSync(dir, { recursive: true });
		// Stale-file conflict detection: if the caller loaded a specific version
		// and the file on disk has changed since, refuse instead of clobbering.
		if (expectedHash !== undefined && existsSync(path)) {
			const actual = sha256(readFileSync(path, 'utf-8'));
			if (actual !== expectedHash) {
				return { status: 'conflict', id, expectedHash, actualHash: actual };
			}
		}
		const text = serialize(doc);
		writeFileSync(path, text);
		return { status: 'saved', id, hash: sha256(text) };
	} catch (e) {
		return { status: 'error', id, error: (e as Error).message };
	}
}

// ---------------------------------------------------------------------------
// Deleting
// ---------------------------------------------------------------------------

export function deleteDeck(dir: string, id: string): { status: 'deleted' } | { status: 'missing' } | { status: 'error'; error: string } {
	return deleteDocument(dir, id);
}

function deleteDocument(dir: string, id: string): { status: 'deleted' } | { status: 'missing' } | { status: 'error'; error: string } {
	if (!isValidId(id)) return { status: 'error', error: 'Missing or invalid id' };
	const path = join(dir, id + '.json');
	if (!existsSync(path)) return { status: 'missing' };
	try {
		rmSync(path);
		return { status: 'deleted' };
	} catch (e) {
		return { status: 'error', error: (e as Error).message };
	}
}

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
