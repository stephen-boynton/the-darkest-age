<script lang="ts">
	import { emblemUrl, hoverUrl } from '../art';
	// Live card preview: the selected emblem art plus the hover-variant image
	// as a secondary reference, always visible next to the form.
	let { artFamily, artTier }: { artFamily: string; artTier: number } = $props();
</script>

<div class="rounded-lg border border-gray-700 bg-gray-800/50 p-4">
	<h3 class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">Live Preview</h3>
	{#if artFamily}
		<div class="flex items-start justify-center gap-4">
			<img src={emblemUrl(artFamily, artTier)} alt="Card art preview" class="max-h-96 w-auto rounded shadow-lg" />
			<img src={hoverUrl(artFamily, artTier)} alt="Card hover art preview" class="max-h-48 w-auto rounded opacity-80" />
		</div>
	{:else}
		<img src="/art/base_cards/cut/Back_Card_emblem_text_panel.png" alt="No art selected" class="mx-auto max-h-96 w-auto rounded shadow-lg" />
	{/if}
	<p class="mt-2 text-center text-xs text-gray-500">
		{artFamily ? `${artFamily} · tier ${artTier}` : 'No art selected'}
	</p>
</div>
