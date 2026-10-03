<script lang="ts">
	// A class image exactly as players see it: the served image, or the class
	// placeholder (its initials over its tint) when the filename isn't served
	// or the image fails to load. The swap on a load error happens once.
	let {
		url,
		placeholder,
		alt,
		size,
		note = false,
		testid,
	}: {
		url: string | null;
		placeholder: { initials: string; tint: string };
		alt: string;
		/** 'small' draws a round medallion, 'large' a rounded panel. */
		size: 'small' | 'large';
		/** Say so under the placeholder, for the form's image previews. */
		note?: boolean;
		testid?: string;
	} = $props();

	let failedUrl = $state<string | null>(null);
	const showsImage = $derived(url !== null && failedUrl !== url);
	const shape = $derived(size === 'small' ? 'h-14 w-14 rounded-full text-lg' : 'h-40 w-full rounded-lg text-5xl');
</script>

<div class="flex flex-col items-center gap-1" data-testid={testid}>
	{#if showsImage}
		<img src={url} {alt} class="{shape} border border-gray-900 object-cover" onerror={() => (failedUrl = url)} />
	{:else}
		<div class="{shape} grid place-items-center border-2 border-gray-900 font-bold text-white/80" style="background: {placeholder.tint}" title={alt}>
			{placeholder.initials}
		</div>
		{#if note}<span class="text-xs text-gray-500">not served: shows placeholder</span>{/if}
	{/if}
</div>
