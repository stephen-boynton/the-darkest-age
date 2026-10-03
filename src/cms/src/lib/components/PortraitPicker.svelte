<script lang="ts">
	// Portrait picker for a class image: the current choice plus a toggled,
	// filterable thumbnail grid of every file in src/art/portraits/. Picking a
	// portrait (or "None") writes its filename into the bound value and closes.
	import { classImageUrl } from '../../../../content/art.js';

	let {
		value = $bindable(),
		portraits,
		id,
	}: {
		value: string;
		/** Every portrait filename the dev server lists. */
		portraits: string[];
		/** The toggle button's id, for the field label. */
		id: string;
	} = $props();

	let open = $state(false);
	let filter = $state('');

	const current = $derived(value.trim());
	const missing = $derived(current !== '' && !portraits.includes(current));
	const shown = $derived.by(() => {
		const needle = filter.trim().toLowerCase();
		return needle === '' ? portraits : portraits.filter((name) => name.toLowerCase().includes(needle));
	});

	function pick(name: string) {
		value = name;
		open = false;
	}
</script>

<div class="space-y-1">
	<button
		{id}
		type="button"
		class="flex w-full items-center justify-between rounded border border-gray-700 bg-gray-900 px-3 py-1.5 text-left text-sm hover:border-gray-500"
		aria-expanded={open}
		onclick={() => (open = !open)}
	>
		<span class={current === '' ? 'text-gray-500' : 'font-mono'}>{current === '' ? 'None' : current}</span>
		<span class="text-xs text-gray-400">{open ? 'Close' : 'Choose…'}</span>
	</button>
	{#if missing}<p class="text-xs text-amber-400">"{current}" is not in src/art/portraits/</p>{/if}

	{#if open}
		<div class="space-y-2 rounded border border-gray-700 bg-gray-900/60 p-2" data-testid="{id}-picker">
			<input
				class="w-full rounded border border-gray-700 bg-gray-900 px-2 py-1 text-sm"
				placeholder="Filter {portraits.length} portraits…"
				aria-label="Filter portraits"
				bind:value={filter}
			/>
			<div class="grid max-h-72 grid-cols-4 gap-2 overflow-y-auto sm:grid-cols-6">
				<button
					type="button"
					aria-pressed={current === ''}
					class="grid aspect-square place-items-center rounded border-2 text-xs text-gray-400 {current === '' ? 'border-amber-400' : 'border-gray-700 hover:border-gray-400'}"
					onclick={() => pick('')}
				>None</button>
				{#each shown as name (name)}
					<button
						type="button"
						title={name}
						aria-label={name}
						aria-pressed={current === name}
						class="overflow-hidden rounded border-2 {current === name ? 'border-amber-400 ring-2 ring-amber-400/50' : 'border-transparent hover:border-gray-400'}"
						onclick={() => pick(name)}
					>
						<img src={classImageUrl(name)} alt={name} loading="lazy" class="aspect-square w-full object-cover" />
					</button>
				{/each}
			</div>
			{#if shown.length === 0}<p class="text-xs text-gray-500">No portraits match "{filter}".</p>{/if}
		</div>
	{/if}
</div>
