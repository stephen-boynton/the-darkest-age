<script lang="ts">
	import type { ArtTuple } from '../api';
	import { emblemUrl } from '../art';

	// Family dropdown + 3x3 tier grid. `art` is a bindable two-way field pair
	// mutated in place by the parent draft.
	let { families, artFamily = $bindable(), artTier = $bindable() }: {
		families: ArtTuple[];
		artFamily: string;
		artTier: number;
	} = $props();

	const familyNames = $derived([...new Set(families.map((f) => f.family))]);
	const tiers = $derived(
		families.filter((f) => f.family === artFamily).map((f) => f.tier),
	);

</script>

<div class="space-y-3">
	<div>
		<label class="block text-xs font-semibold uppercase tracking-wide text-gray-400" for="art-family">Art Family</label>
		<select
			id="art-family"
			class="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-2 py-1.5 text-sm"
			bind:value={artFamily}
		>
			<option value="">(none)</option>
			{#each familyNames as family}
				<option value={family}>{family}</option>
			{/each}
		</select>
	</div>

	{#if artFamily}
		<div>
			<span class="block text-xs font-semibold uppercase tracking-wide text-gray-400">Art Tier</span>
			<div class="mt-1 grid grid-cols-3 gap-2">
				{#each tiers as tier (tier)}
					<button
						type="button"
						aria-label={`${artFamily} tier ${tier}`}
						aria-pressed={artTier === tier}
						class="overflow-hidden rounded border-2 transition {artTier === tier
							? 'border-amber-400 ring-2 ring-amber-400/50'
							: 'border-transparent hover:border-gray-400'}"
						onclick={() => (artTier = tier)}
					>
						<img src={emblemUrl(artFamily, tier)} alt={`${artFamily} tier ${tier}`} class="h-auto w-full" />
					</button>
				{/each}
			</div>
		</div>
	{/if}
</div>
