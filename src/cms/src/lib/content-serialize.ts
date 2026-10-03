// Shared canonical-content serialization helpers used by both the deck
// document store (api.ts) and the canonical card store (canonical-store.ts).
import { createHash } from 'node:crypto';

export function hashText(text: string): string {
	return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function serializeTabIndented(value: unknown): string {
	return JSON.stringify(value, null, '\t') + '\n';
}
