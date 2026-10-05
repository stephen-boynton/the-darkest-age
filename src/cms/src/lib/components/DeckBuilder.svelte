<script lang="ts">
	// Deck builder: card pool on the left, deck composition on the right,
	// live summary bar on top, metadata form below. Per the 04-deck-builder-design
	// resolution: click to add, click a deck entry to remove one copy, "×" removes
	// all copies; no deck-size or duplicate constraints (deferred to Godot).
	// Holds local $state copies of the draft so reactivity works regardless of
	// how the caller created the draft object; every change is pushed back out
	// through onupdate(draft).
	import { slugify } from '../slug';
	import {
		addCard,
		deckSummary,
		handChance,
		HAND_SIZE,
		entriesToCardIds,
		removeAllCards,
		removeOneCard,
		type DeckDraft,
	} from '../deck-draft';
	import { cardThumbUrl } from '../art';
	import type { CanonicalCard } from '../canonical-card';
	import CardHover from './CardHover.svelte';

	let { cards, draft, onupdate }: { cards: CanonicalCard[]; draft: DeckDraft; onupdate: (d: DeckDraft) => void } = $props();

	// svelte-ignore state_referenced_locally
	let entries = $state(draft.entries);

	// svelte-ignore state_referenced_locally
	let name = $state(draft.name);
	// svelte-ignore state_referenced_locally
	let id = $state(draft.id);
	// svelte-ignore state_referenced_locally
	let idEdited = $state(draft.idEdited);
	// svelte-ignore state_referenced_locally
	let description = $state(draft.description);

	function emit() {
		onupdate({ id, idEdited, name, description, entries });
	}

	function add(cardId: string) {
		entries = addCard(entries, cardId);
		emit();
	}

	function removeOne(cardId: string) {
		entries = removeOneCard(entries, cardId);
		emit();
	}

	function removeAll(cardId: string) {
		entries = removeAllCards(entries, cardId);
		emit();
	}

	let search = $state('');

	const definitions = $derived(cards);
	const byId = $derived(new Map(definitions.map((c) => [c.id, c])));
	const filtered = $derived.by(() => {
		const q = search.trim().toLowerCase();
		return q === '' ? definitions : definitions.filter((c) => c.name.toLowerCase().includes(q));
	});
	const summary = $derived(deckSummary(entriesToCardIds(entries), definitions));

	function onNameBlur() {
		if (!idEdited && name) id = slugify(name);
		emit();
	}
</script>

{#snippet editLink(cardId: string, name: string, className: string)}
	<a
		class="rounded px-1 text-xs text-gray-400 hover:bg-gray-700 hover:text-gray-100 {className}"
		href="?card={cardId}"
		target="_blank"
		title="Edit {name} in a new tab"
		data-testid="edit-card-{cardId}"
		onclick={(e) => e.stopPropagation()}>✎</a
	>
{/snippet}

<div class="grid gap-6 lg:grid-cols-2">
	<!-- Left: card pool -->
	<section aria-label="Card pool">
		<input
			class="mb-3 w-full rounded border border-gray-700 bg-gray-800 px-3 py-1.5 text-sm"
			type="search"
			placeholder="Search cards…"
			bind:value={search}
		/>
		<div class="grid max-h-[32rem] grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-3">
			{#each filtered as card (card.id)}
				<CardHover {card} class="relative">
					<button
						class="flex w-full flex-col items-center rounded-lg border border-gray-700 bg-gray-800/40 p-2 hover:border-indigo-500"
						data-testid="pool-card-{card.id}"
						title="Add {card.name} to deck"
						onclick={() => add(card.id)}
					>
						<img src={cardThumbUrl(card)} alt={card.name} class="h-24 w-auto rounded" />
						<span class="mt-1 text-xs font-medium">{card.name}</span>
					</button>
					{@render editLink(card.id, card.name, 'absolute right-1 top-1')}
				</CardHover>
			{/each}
		</div>
	</section>

	<!-- Right: composition + metadata -->
	<section aria-label="Deck composition">
		<div class="mb-3 flex gap-4 rounded border border-gray-700 bg-gray-800/60 px-4 py-2 text-sm" data-testid="deck-summary">
			<span><span class="font-semibold">{summary.count}</span> cards</span>
			<span>avg cost <span class="font-semibold">{summary.avgCost.toFixed(1)}</span></span>
			<span><span class="font-semibold">{summary.unique}</span> unique</span>
			<span class="text-gray-400" data-testid="hand-size">odds for a {HAND_SIZE}-card hand</span>
		</div>

		<ul class="mb-6 max-h-72 space-y-1 overflow-y-auto">
			{#each entries as entry (entry.cardId)}
				{@const card = byId.get(entry.cardId)}
				<CardHover tag="li" {card} class="flex items-center gap-2 rounded border border-gray-700 bg-gray-800/40 px-3 py-1.5 text-sm">
					<img src={cardThumbUrl(card)} alt={card?.name ?? entry.cardId} class="h-10 w-10 rounded" />
					<span class="flex-1">{card?.name ?? entry.cardId}</span>
					<span class="font-mono" data-testid="count-{entry.cardId}">×{entry.count}</span>
					<span class="w-10 text-right font-mono text-xs text-gray-400" data-testid="odds-{entry.cardId}">· {Math.round(handChance(entry.count, summary.count) * 100)}%</span>
					{@render editLink(entry.cardId, card?.name ?? entry.cardId, '')}
					<button class="text-xs text-gray-400 hover:text-red-400" title="Remove one copy of {entry.cardId}" onclick={() => removeOne(entry.cardId)}>−</button>
					<button class="text-xs text-gray-400 hover:text-red-400" title="Remove all copies of {entry.cardId}" onclick={() => removeAll(entry.cardId)}>×</button>
				</CardHover>
			{/each}
		</ul>

		<div class="space-y-3 rounded border border-gray-700 bg-gray-800/40 p-4">
			<div>
				<label class="block text-xs text-gray-400" for="deck-name">Name</label>
				<input
					id="deck-name"
					class="w-full rounded border border-gray-700 bg-gray-900 px-3 py-1.5 text-sm"
					bind:value={name}
					onblur={onNameBlur}
				/>
			</div>
			<div>
				<label class="block text-xs text-gray-400" for="deck-id">ID</label>
				<input
					id="deck-id"
					class="w-full rounded border border-gray-700 bg-gray-900 px-3 py-1.5 font-mono text-sm"
					bind:value={id}
					oninput={() => (idEdited = id !== '')}
				/>
			</div>
			<div>
				<label class="block text-xs text-gray-400" for="deck-description">Description</label>
				<textarea id="deck-description" class="w-full rounded border border-gray-700 bg-gray-900 px-3 py-1.5 text-sm" rows="2" bind:value={description} oninput={emit}></textarea>
			</div>
		</div>
	</section>
</div>
