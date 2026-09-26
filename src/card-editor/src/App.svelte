<script lang="ts">
	import { onMount } from 'svelte';
	import { blankCard, canonicalCardToDraft, draftToCanonicalCard, validateDraft, type CardDraft } from './lib/card-draft';
	import type { CanonicalCard } from './lib/canonical-card';
	import { slugify } from './lib/slug';
	import { cardThumbUrl } from './lib/art';
	import { emptyDeckDraft, deckDraftToDefinition, deckDefinitionToDraft, canonicalDeckToDefinition, validateDeckDraft, type DeckDraft } from './lib/deck-draft';
	import DeckBuilder from './lib/components/DeckBuilder.svelte';
	import ErrorBanner from './lib/components/ErrorBanner.svelte';
	import { diffLines } from './lib/diff';
	import type { ArtTuple } from './lib/api';
	import { EditorSession } from './lib/editor-session.svelte';
	import type { CanonicalDeckEntry, DeckDefinition, FieldError } from './lib/types';
	import CardForm from './lib/components/CardForm.svelte';
	import CardPreview from './lib/components/CardPreview.svelte';

	let cardFile = $state<{ cards: CanonicalCard[]; hash: string }>({ cards: [], hash: '' });
	// Canonical deck catalog: { deckId: { name, description, deckType, cards } } plus the file content hash.
	let decks = $state<{ decks: Record<string, CanonicalDeckEntry>; hash: string }>({ decks: {}, hash: '' });
	let families: ArtTuple[] = $state([]);

	const firstFamily = $derived(families.length > 0 ? families[0].family : '');

	const cardSession = new EditorSession<CardDraft, CanonicalCard>({
		endpoint: '/api/save-card',
		conflictPrompt: () => 'cards.json was modified externally. Overwrite anyway?',
		saveBody: (doc, hash): unknown => ({ card: doc, mode: cardSession.isNew ? 'create' : 'upsert', _hash: hash }),
		blank: () => blankCard(firstFamily),
		toDoc: (draft) => draftToCanonicalCard(draft).card,
		fromDoc: canonicalCardToDraft,
		validate: validateDraft,
	});

	const deckSession = new EditorSession<DeckDraft, DeckDefinition>({
		endpoint: '/api/save-deck',
		conflictPrompt: (doc) => `decks.json was modified externally (deck "${doc.id}"). Overwrite anyway?`,
		saveBody: (doc, hash): unknown => ({ deck: doc, mode: deckSession.isNew ? 'create' : 'upsert', _hash: hash }),
		blank: () => emptyDeckDraft(),
		toDoc: deckDraftToDefinition,
		fromDoc: deckDefinitionToDraft,
		// Names must stay unique across decks, as the content catalog requires.
		validate: (draft: DeckDraft): FieldError[] => validateDeckDraft(draft, Object.entries(decks.decks).filter(([id]) => id !== deckSession.originalId).map(([, deck]) => deck.name)),
	});

	let showDiff = $state(false);
	let deckBuilderVersion = $state(0); // bump to remount DeckBuilder with fresh state
	const diff = $derived(cardSession.dirty ? diffLines(cardSession.savedSnapshot === '' ? '' : JSON.stringify(JSON.parse(cardSession.savedSnapshot), null, '\t') + '\n', JSON.stringify(draftToCanonicalCard(cardSession.draft).card, null, '\t') + '\n') : []);

	onMount(async () => {
		await reload();
	});

	async function reload() {
		const [cardsRes, decksRes, artRes] = await Promise.all([
			fetch('/api/cards'),
			fetch('/api/decks'),
			fetch('/api/art-families'),
		]);
		if (cardsRes.ok) cardFile = await cardsRes.json();
		if (decksRes.ok) decks = await decksRes.json();
		if (artRes.ok) families = await artRes.json();
	}

	function discard() {
		cardSession.discard();
	}

	async function save() {
		cardSession.status = '';
		if (cardSession.errors.length > 0) {
			cardSession.status = 'Fix validation errors before saving.';
			return;
		}
		const doc = draftToCanonicalCard(cardSession.draft).card;
		if (cardSession.isNew && cardFile.cards.some((c) => c.id === doc.id)) {
			cardSession.status = `A card with id "${doc.id}" already exists in cards.json. Use Save as new or edit it from the list.`;
			return;
		}
		const renamed = !cardSession.isNew && cardSession.originalId && doc.id !== cardSession.originalId;
		if (renamed && cardFile.cards.some((c) => c.id === doc.id)) {
			cardSession.status = `A card with id "${doc.id}" already exists in cards.json. Choose a different ID.`;
			return;
		}
		if (renamed) {
			if (!confirm(`Rename "${cardSession.originalId}" to "${doc.id}"? The old file will be removed.`)) return;
		}
		if (!(await cardSession.save(doc))) return;
		cardFile.hash = cardSession.originalHash ?? cardFile.hash;
		if (renamed) {
			const res = await fetch('/api/delete-card', { method: 'POST', body: JSON.stringify({ id: cardSession.originalId }) });
			if (res.ok) cardFile.hash = (await res.json()).hash ?? cardFile.hash;
		}
		cardSession.originalId = doc.id;
		cardSession.isNew = false;
		cardSession.status = `Saved ${doc.id} into cards.json`;
		await reload();
	}

	async function saveAsNew() {
		cardSession.status = '';
		if (cardSession.errors.length > 0) {
			cardSession.status = 'Fix validation errors before saving.';
			return;
		}
		const name = prompt('New card name:', cardSession.draft.name ? cardSession.draft.name + ' II' : '');
		if (!name) return;
		const doc = { ...draftToCanonicalCard(cardSession.draft).card, name, id: uniqueSlug(slugify(name)) };
		if (!(await cardSession.save(doc))) return;
		cardFile.hash = cardSession.originalHash ?? cardFile.hash;
		cardSession.originalId = doc.id;
		cardSession.draft = canonicalCardToDraft(doc);
		cardSession.isNew = false;
		cardSession.status = `Saved ${doc.id} into cards.json`;
		await reload();
	}

	function uniqueSlug(base: string): string {
		let id = base || 'card';
		let n = 2;
		const taken = new Set(cardFile.cards.map((c) => c.id));
		while (taken.has(id) && id !== cardSession.originalId) id = `${base}_${n++}`;
		return id;
	}

	function onKeyDown(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && event.key === 's') {
			event.preventDefault();
			if (deckSession.active) void saveDeckDoc();
			else if (cardSession.active) void save();
		}
	}

	async function deleteCard(canonical: CanonicalCard) {
		if (!confirm(`Delete '${canonical.name}'? This removes it from cards.json and cannot be undone.`)) return;
		const res = await fetch('/api/delete-card', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id: canonical.id }),
		});
		const body = await res.json();
		if (res.ok && body.status === 'deleted') cardFile.hash = body.hash;
		else if (!res.ok && body.status !== 'missing') {
			cardSession.status = `Delete failed: ${body.error ?? res.statusText}`;
			return;
		}
		cardSession.status = `Deleted ${canonical.id} from cards.json`;
		await reload();
	}

	// ------------------------------------------------------------------
	// Deck builder flow
	// ------------------------------------------------------------------
	function updateDeckDraft(d: DeckDraft) {
		deckSession.draft = d;
	}

	async function deleteDeckEntry(deckId: string) {
		if (!confirm(`Delete deck '${deckId}'? This removes it from decks.json and cannot be undone.`)) return;
		const res = await fetch('/api/delete-deck', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id: deckId }),
		});
		const body = await res.json();
		if (res.ok && body.status === 'deleted') decks.hash = body.hash;
		else if (!res.ok && body.status !== 'missing') {
			deckSession.status = `Delete failed: ${body.error ?? res.statusText}`;
			return;
		}
		deckSession.status = `Deleted deck "${deckId}" from decks.json`;
		await reload();
	}

	async function saveDeckDoc(): Promise<boolean> {
		deckSession.status = '';
		if (deckSession.errors.length > 0) {
			deckSession.status = 'Fix validation errors before saving.';
			return false;
		}
		const doc = deckDraftToDefinition(deckSession.draft);
		if ((deckSession.isNew || doc.id !== deckSession.originalId) && doc.id in decks.decks) {
			deckSession.status = `A deck with id "${doc.id}" already exists. Choose a different ID.`;
			return false;
		}
		if (!(await deckSession.save(doc))) return false;
		deckSession.originalId = doc.id;
		deckSession.isNew = false;
		deckSession.status = `Saved deck "${doc.id}" into decks.json`;
		await reload();
		return true;
	}
</script>

<svelte:window onkeydown={onKeyDown} onbeforeunload={(e) => { if (cardSession.dirty || deckSession.dirty) e.preventDefault(); }} />

<main class="mx-auto max-w-7xl p-6">
	<header class="mb-6 flex items-center justify-between">
		<h1 class="text-2xl font-bold">Card Editor</h1>
		{#if cardSession.status && !cardSession.active && !deckSession.active}<p class="text-sm text-amber-400">{cardSession.status}</p>{/if}
		<div class="flex items-center gap-2">
			<button class="rounded bg-gray-700 px-4 py-2 text-sm font-semibold hover:bg-gray-600" data-testid="deck-builder-nav" onclick={() => { cardSession.active = false; deckSession.active = true; }}>
				Deck Builder
			</button>
			<button class="rounded bg-indigo-600 px-4 py-2 text-sm font-semibold hover:bg-indigo-500" onclick={() => cardSession.create()}>
				+ New Card
			</button>
		</div>
	</header>

	{#if !cardSession.active && !deckSession.active}
		<section class="mb-8">
			<h2 class="mb-3 text-lg font-semibold">Cards ({cardFile.cards.length})</h2>
			<div class="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
				{#each cardFile.cards as card, i (i)}
					<div class="group relative flex flex-col items-center rounded-lg border border-gray-700 bg-gray-800/40 p-3 hover:border-indigo-500">
						<button class="flex flex-col items-center" onclick={() => cardSession.edit(card, cardFile.hash)}>
							<img src={cardThumbUrl(card)} alt={card.name} class="h-32 w-auto rounded" />
							<span class="mt-2 text-sm font-medium">{card.name}</span>
							<span class="text-xs text-gray-500">action cost {card.actionCost}</span>
						</button>
						<button
							class="absolute right-1.5 top-1.5 rounded px-1.5 py-0.5 text-xs opacity-0 transition-opacity group-hover:opacity-100 hover:bg-red-500/20 text-red-400"
							title="Delete card"
							data-testid="delete-card-{card.id}"
							onclick={() => void deleteCard(card)}
						>
							🗑
						</button>
					</div>
				{/each}
			</div>
		</section>

		<section>
			<h2 class="mb-3 flex items-center gap-3 text-lg font-semibold">
				Decks ({Object.keys(decks.decks).length})
				<button class="rounded bg-indigo-600 px-3 py-1 text-sm font-semibold hover:bg-indigo-500" onclick={() => { deckSession.create(); deckBuilderVersion++; }}>+ New Deck</button>
			</h2>
			<ul class="list-inside list-disc text-sm text-gray-400">
				{#each Object.entries(decks.decks) as [deckId, deck], i (deckId)}
					<li class="flex items-center gap-2">
						<span>{deck.name} <span class="text-gray-600">({deckId} · {deck.deckType} · {deck.cards.length} cards)</span></span>
						<button class="rounded bg-gray-700 px-2 py-0.5 text-xs hover:bg-gray-600" data-testid="edit-deck-{deckId}" onclick={() => { deckSession.edit(canonicalDeckToDefinition(deckId, deck), decks.hash); deckBuilderVersion++; }}>Edit</button>
					<button class="rounded px-2 py-0.5 text-xs text-red-400 hover:bg-red-500/20 hover:text-red-300" title="Delete deck {deckId}" data-testid="delete-deck-{deckId}" onclick={() => void deleteDeckEntry(deckId)}>🗑</button>
					</li>
				{/each}
			</ul>
		</section>
	{:else if deckSession.active}
		<section class="mb-4 flex items-center gap-3">
			<button class="text-sm text-gray-400 underline" onclick={() => deckSession.discard()}>← Back to list</button>
			<h2 class="text-lg font-semibold">
				{deckSession.isNew ? 'New Deck' : `Editing: ${deckSession.originalId}`}
				{#if deckSession.dirty}<span class="ml-2 inline-block h-2 w-2 rounded-full bg-amber-400" title="Unsaved changes"></span>{/if}
			</h2>
			<button class="ml-auto rounded bg-green-600 px-4 py-1.5 text-sm font-semibold hover:bg-green-500 disabled:opacity-40" disabled={deckSession.errors.length > 0} onclick={() => void saveDeckDoc()}>Save Deck</button>
		</section>
		{#if deckSession.status}<p class="mb-3 text-sm {deckSession.status.startsWith('Saved') ? 'text-green-400' : 'text-amber-400'}">{deckSession.status}</p>{/if}
		{#if deckSession.errors.length > 0}
			<ErrorBanner errors={deckSession.errors} testid="deck-error-banner" />
		{/if}
		{#key deckBuilderVersion}
			<DeckBuilder cards={cardFile.cards} draft={deckSession.draft} onupdate={updateDeckDraft} />
		{/key}
	{:else}
		<section class="mb-4 flex items-center gap-3">
			<button class="text-sm text-gray-400 underline" onclick={discard}>← Back to list</button>
			<h2 class="text-lg font-semibold">
				{cardSession.isNew ? 'New Card' : `Editing: ${cardSession.originalId}`}
				{#if cardSession.dirty}<span class="ml-2 inline-block h-2 w-2 rounded-full bg-amber-400" title="Unsaved changes"></span>{/if}
			</h2>
			<div class="ml-auto flex items-center gap-2">
				<button class="rounded bg-green-600 px-4 py-1.5 text-sm font-semibold hover:bg-green-500 disabled:opacity-40" onclick={save}>Save</button>
				<button class="rounded bg-gray-700 px-3 py-1.5 text-sm hover:bg-gray-600" onclick={saveAsNew}>Save as new</button>
				<button class="rounded px-3 py-1.5 text-sm text-gray-400 hover:text-gray-200" onclick={discard}>Discard</button>
				{#if cardSession.dirty}
					<button class="px-1 text-xs text-gray-400 underline hover:text-gray-200" data-testid="view-diff" onclick={() => (showDiff = !showDiff)}>
						{showDiff ? 'Hide diff' : 'View diff'}
					</button>
				{/if}
			</div>
		</section>
		{#if cardSession.status}<p class="mb-3 text-sm {cardSession.status.startsWith('Saved') ? 'text-green-400' : 'text-amber-400'}">{cardSession.status}</p>{/if}
		{#if showDiff && cardSession.dirty}
			<div class="mb-3 max-h-72 overflow-auto rounded border border-gray-700 bg-gray-900 p-3" data-testid="diff-panel">
				<h3 class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">Unsaved changes</h3>
				<pre class="font-mono text-xs leading-5">{#each diff as line}<span class={line.type === 'added' ? 'text-green-400' : line.type === 'removed' ? 'text-red-400' : 'text-gray-500'}>{line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}{line.text}</span>{'\n'}{/each}</pre>
			</div>
		{/if}

		<div class="grid gap-6 lg:grid-cols-2">
			<div>
				<CardForm bind:draft={cardSession.draft} errors={cardSession.errors} {families} />
			</div>
			<div class="space-y-4">
				<CardPreview artFamily={cardSession.draft.artFamily} artTier={cardSession.draft.artTier} />
				{#if cardSession.errors.length > 0}
					<ErrorBanner errors={cardSession.errors} title="{cardSession.errors.length} validation error{cardSession.errors.length === 1 ? '' : 's'}" />
				{/if}
			</div>
		</div>
	{/if}
</main>
