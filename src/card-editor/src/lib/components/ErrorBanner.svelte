<script lang="ts">
	// Shared validation-error banner used by the card and deck editor flows.
	import type { FieldError } from '../types';

	let {
		errors,
		title,
		testid = 'error-banner',
	}: { errors: FieldError[]; title?: string; testid?: string } = $props();
</script>

<div class="mb-3 rounded border border-red-500/50 bg-red-500/10 p-3" data-testid={testid}>
	{#if title}<h3 class="text-sm font-semibold text-red-300">{title}</h3>{/if}
	<ul class="list-inside list-disc text-xs text-red-300 {title ? 'mt-1' : ''}">
		{#each errors as error}
			<li><span class="font-mono">{error.field}</span>: {error.message}</li>
		{/each}
	</ul>
</div>
