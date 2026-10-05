<script lang="ts">
	import type { CanonicalClassEntry, CanonicalDeckEntry } from '../types';

	let { classes, decks, onedit, ondelete, oncreate }: {
		classes: Record<string, CanonicalClassEntry>;
		decks: Record<string, CanonicalDeckEntry>;
		onedit: (id: string) => void;
		ondelete: (id: string) => void;
		oncreate: () => void;
	} = $props();

	let search = $state('');
	const rows = $derived.by(() => {
		const q = search.trim().toLowerCase();
		return Object.entries(classes).filter(([id, klass]) => q === '' || id.toLowerCase().includes(q) || klass.name.toLowerCase().includes(q));
	});
</script>

<div class="mb-3 flex items-center gap-3">
	<input class="w-72 rounded border border-gray-700 bg-gray-800 px-3 py-1.5 text-sm" type="search" placeholder="Search classes…" aria-label="Search classes" bind:value={search} />
	<button class="rounded bg-indigo-600 px-3 py-1.5 text-sm font-semibold hover:bg-indigo-500" data-testid="new-class" onclick={oncreate}>+ New Class</button>
</div>
<table class="w-full text-left text-base">
	<thead class="border-b border-gray-700 text-sm text-gray-400">
		<tr><th class="px-3 py-2">Name</th><th class="px-3 py-2">ID</th><th class="px-3 py-2">Type</th><th class="px-3 py-2">HP / energy / draw</th><th class="px-3 py-2">Default deck</th><th></th></tr>
	</thead>
	<tbody>
		{#each rows as [id, klass] (id)}
			<tr class="cursor-pointer border-b border-gray-800 hover:bg-gray-800/70" data-testid="class-row-{id}" onclick={() => onedit(id)}>
				<td class="px-3 py-3 font-medium">{klass.name}</td>
				<td class="px-3 py-3 font-mono text-sm text-gray-400">{id}</td>
				<td class="px-3 py-3">{klass.classType}</td>
				<td class="px-3 py-3 font-mono">{klass.maxHp} / {klass.energy} / {klass.handDraw}</td>
				<td class="px-3 py-3">{decks[klass.defaultDeck]?.name ?? klass.defaultDeck}</td>
				<td class="whitespace-nowrap px-3 py-3 text-right">
					<button class="rounded bg-gray-700 px-3 py-1 text-sm hover:bg-gray-600" data-testid="edit-class-{id}" onclick={(e) => { e.stopPropagation(); onedit(id); }}>Edit</button>
					<button class="ml-1 rounded px-3 py-1 text-sm text-red-400 hover:bg-red-500/20" title="Delete class {id}" data-testid="delete-class-{id}" onclick={(e) => { e.stopPropagation(); ondelete(id); }}>Delete</button>
				</td>
			</tr>
		{/each}
	</tbody>
</table>
