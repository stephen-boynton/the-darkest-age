<script lang="ts">
	import type { CanonicalDeckEntry } from '../types';

	let { decks, defaultFor, onedit, ondelete, oncreate }: {
		decks: Record<string, CanonicalDeckEntry>;
		/** Class names using each deck as their default: the delete guard, visible before a click. */
		defaultFor: Record<string, string[]>;
		onedit: (id: string) => void;
		ondelete: (id: string) => void;
		oncreate: () => void;
	} = $props();

	let search = $state('');
	const rows = $derived.by(() => {
		const q = search.trim().toLowerCase();
		return Object.entries(decks).filter(([id, deck]) => q === '' || id.toLowerCase().includes(q) || deck.name.toLowerCase().includes(q));
	});
</script>

<div class="mb-3 flex items-center gap-3">
	<input class="w-72 rounded border border-gray-700 bg-gray-800 px-3 py-1.5 text-sm" type="search" placeholder="Search decks…" aria-label="Search decks" bind:value={search} />
	<button class="rounded bg-indigo-600 px-3 py-1.5 text-sm font-semibold hover:bg-indigo-500" data-testid="new-deck" onclick={oncreate}>+ New Deck</button>
</div>
<table class="w-full text-left text-base">
	<thead class="border-b border-gray-700 text-sm text-gray-400">
		<tr><th class="px-3 py-2">Name</th><th class="px-3 py-2">ID</th><th class="px-3 py-2">Cards</th><th class="px-3 py-2">Default for</th><th></th></tr>
	</thead>
	<tbody>
		{#each rows as [id, deck] (id)}
			<tr class="cursor-pointer border-b border-gray-800 hover:bg-gray-800/70" data-testid="deck-row-{id}" onclick={() => onedit(id)}>
				<td class="px-3 py-3 font-medium">{deck.name}</td>
				<td class="px-3 py-3 font-mono text-sm text-gray-400">{id}</td>
				<td class="px-3 py-3 font-mono">{deck.cards.length}</td>
				<td class="px-3 py-3" data-testid="default-for-{id}">{defaultFor[id]?.join(', ') ?? ''}</td>
				<td class="whitespace-nowrap px-3 py-3 text-right">
					<button class="rounded bg-gray-700 px-3 py-1 text-sm hover:bg-gray-600" data-testid="edit-deck-{id}" onclick={(e) => { e.stopPropagation(); onedit(id); }}>Edit</button>
					<button class="ml-1 rounded px-3 py-1 text-sm text-red-400 hover:bg-red-500/20" title="Delete deck {id}" data-testid="delete-deck-{id}" onclick={(e) => { e.stopPropagation(); ondelete(id); }}>Delete</button>
				</td>
			</tr>
		{/each}
	</tbody>
</table>
