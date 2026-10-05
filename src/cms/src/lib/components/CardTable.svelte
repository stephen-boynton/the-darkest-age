<script lang="ts">
	import type { CanonicalCard } from '../canonical-card';
	import { cardThumbUrl } from '../art';
	import { effectSummary } from '../card-stats';
	import CardHover from './CardHover.svelte';

	let { cards, onedit, ondelete, oncreate }: {
		cards: CanonicalCard[];
		onedit: (card: CanonicalCard) => void;
		ondelete: (card: CanonicalCard) => void;
		oncreate: () => void;
	} = $props();

	let search = $state('');
	let sort = $state<'name' | 'cost' | null>(null);
	const rows = $derived.by(() => {
		const q = search.trim().toLowerCase();
		const found = cards.filter((c) => q === '' || c.id.toLowerCase().includes(q) || c.name.toLowerCase().includes(q));
		if (sort === 'name') return found.toSorted((a, b) => a.name.localeCompare(b.name));
		if (sort === 'cost') return found.toSorted((a, b) => a.actionCost - b.actionCost || a.name.localeCompare(b.name));
		return found;
	});
</script>

<div class="mb-3 flex items-center gap-3">
	<input class="w-72 rounded border border-gray-700 bg-gray-800 px-3 py-1.5 text-sm" type="search" placeholder="Search cards…" aria-label="Search cards" bind:value={search} />
	<button class="rounded bg-indigo-600 px-3 py-1.5 text-sm font-semibold hover:bg-indigo-500" data-testid="new-card" onclick={oncreate}>+ New Card</button>
</div>
<table class="w-full text-left text-base">
	<thead class="border-b border-gray-700 text-sm text-gray-400">
		<tr>
			<th class="px-3 py-2"></th>
			<th class="px-3 py-2"><button class="hover:text-gray-100 {sort === 'name' ? 'text-gray-100 underline' : ''}" data-testid="sort-name" onclick={() => (sort = 'name')}>Name</button></th>
			<th class="px-3 py-2">ID</th>
			<th class="px-3 py-2">Colour</th>
			<th class="px-3 py-2"><button class="hover:text-gray-100 {sort === 'cost' ? 'text-gray-100 underline' : ''}" data-testid="sort-cost" onclick={() => (sort = 'cost')}>Action / synergy</button></th>
			<th class="px-3 py-2">Effect</th>
			<th></th>
		</tr>
	</thead>
	<tbody>
		{#each rows as card (card.id)}
			<CardHover tag="tr" {card} class="cursor-pointer border-b border-gray-800 hover:bg-gray-800/70" onclick={() => onedit(card)}>
				<td class="px-3 py-2"><img src={cardThumbUrl(card)} alt="" class="h-10 w-auto rounded" /></td>
				<td class="px-3 py-2 font-medium">{card.name}</td>
				<td class="px-3 py-2 font-mono text-sm text-gray-400">{card.id}</td>
				<td class="px-3 py-2">{card.colour}</td>
				<td class="px-3 py-2 font-mono">{card.actionCost} / {card.synergyCost}</td>
				<td class="px-3 py-2 text-sm text-gray-300">
					{effectSummary(card)}
					{#if card.exhaust}<span class="ml-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-xs text-amber-300">exhaust</span>{/if}
				</td>
				<td class="whitespace-nowrap px-3 py-2 text-right">
					<button class="rounded bg-gray-700 px-3 py-1 text-sm hover:bg-gray-600" data-testid="edit-card-{card.id}" onclick={(e) => { e.stopPropagation(); onedit(card); }}>Edit</button>
					<button class="ml-1 rounded px-3 py-1 text-sm text-red-400 hover:bg-red-500/20" title="Delete card" data-testid="delete-card-{card.id}" onclick={(e) => { e.stopPropagation(); ondelete(card); }}>Delete</button>
				</td>
			</CardHover>
		{/each}
	</tbody>
</table>
