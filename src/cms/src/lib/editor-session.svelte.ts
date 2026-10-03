// Shared editor-session state for the card and deck flows in App.svelte.
// Holds the mirrored open/new/dirty/save lifecycle that both flows used to
// duplicate field-for-field, parameterized by endpoint + draft validators.
// Flow-specific pre-save checks (duplicate ids, rename confirms) stay with
// the caller: call `save(doc)` after your own guards, then set status text.
//
// `.svelte.ts` so class fields can use runes.
import type { FieldError } from './types';

export interface EditorSessionOptions<TDraft, TDoc extends { id: string }> {
	/** POST endpoint used by save(), e.g. '/api/save-card'. */
	endpoint: string;
	/** Conflict prompt text when a save hits 409, e.g. 'cards.json was modified externally. Overwrite anyway?'. */
	conflictPrompt: (doc: TDoc) => string;
	/** Request body for save(). Defaults to the doc with an optional `_hash` appended. */
	saveBody?: (doc: TDoc, hash: string | undefined) => unknown;
	blank: () => TDraft;
	/** Snapshot serialization for the dirty check (same JSON both ways). */
	toDoc: (draft: TDraft) => TDoc;
	fromDoc: (doc: TDoc) => TDraft;
	validate: (draft: TDraft) => FieldError[];
}

export class EditorSession<TDraft, TDoc extends { id: string }> {
	#opts: EditorSessionOptions<TDraft, TDoc>;

	active = $state(false);
	isNew = $state(false);
	declare draft: TDraft;
	originalId = $state('');
	originalHash = $state<string | undefined>(undefined);
	savedSnapshot = $state('');
	status = $state('');

	declare errors: FieldError[];
	declare dirty: boolean;

	constructor(opts: EditorSessionOptions<TDraft, TDoc>) {
		this.#opts = opts;
		this.draft = $state(opts.blank());
		this.errors = $derived(this.active ? this.#opts.validate(this.draft) : []);
		this.dirty = $derived(
			this.active && JSON.stringify(this.#opts.toDoc(this.draft)) !== this.savedSnapshot
		);
	}

	/** Open an existing document for editing. */
	edit(doc: TDoc, hash: string): void {
		this.draft = this.#opts.fromDoc(doc);
		this.originalId = doc.id;
		this.originalHash = hash;
		this.savedSnapshot = JSON.stringify(this.#opts.toDoc(this.draft));
		this.isNew = false;
		this.active = true;
		this.status = '';
	}

	/** Start a fresh draft. */
	create(): void {
		this.draft = this.#opts.blank();
		this.originalId = '';
		this.originalHash = undefined;
		this.savedSnapshot = '';
		this.isNew = true;
		this.active = true;
		this.status = '';
	}

	discard(): void {
		this.active = false;
		this.status = '';
	}

	/**
	 * POST doc to the endpoint with optimistic-concurrency hash handling.
	 * On 409, asks the user whether to overwrite; on confirm, resaves without
	 * the expected hash. Returns true on success (and refreshes originalHash /
	 * savedSnapshot); sets `status` and returns false on failure. Does NOT set
	 * the success status — the caller knows its own "Saved …" message.
	 */
	async save(doc: TDoc): Promise<boolean> {
		const res = await fetch(this.#opts.endpoint, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(
				this.#opts.saveBody
					? this.#opts.saveBody(doc, this.originalHash)
					: this.originalHash
						? { ...doc, _hash: this.originalHash }
						: doc,
			),
		});
		if (res.status === 409) {
			const overwrite = confirm(this.#opts.conflictPrompt(doc));
			if (!overwrite) return false;
			this.originalHash = undefined;
			return this.save(doc);
		}
		if (!res.ok) {
			const body = await res.json();
			this.status = `Save failed: ${body.error ?? res.statusText}`;
			return false;
		}
		this.originalHash = (await res.json()).hash;
		this.savedSnapshot = JSON.stringify(doc);
		return true;
	}
}
