<script lang="ts">
	// Wraps a card element and shows its raw stats on hover. The panel is
	// position: fixed from the element's measured rect, so scrolling
	// containers (the deck builder pool) can't clip it; it flips to the other
	// side near viewport edges, hides on pointer leave and on scroll, and
	// never takes pointer events.
	import type { Snippet } from 'svelte';
	import type { CanonicalCard } from '../canonical-card';
	import { cardStatLines } from '../card-stats';

	let { card, tag = 'div', class: className = '', onclick, children }: { card: CanonicalCard | undefined; tag?: string; class?: string; onclick?: () => void; children: Snippet } = $props();

	const GAP = 8;
	let anchor: DOMRect | undefined = $state();
	let panel: HTMLElement | undefined = $state();
	let pos = $state({ left: 0, top: 0 });
	const stats = $derived(card ? cardStatLines(card) : undefined);

	function show(event: PointerEvent) {
		anchor = (event.currentTarget as HTMLElement).getBoundingClientRect();
	}

	function hide() {
		anchor = undefined;
	}

	$effect(() => {
		if (!anchor || !panel) return;
		const { offsetWidth: w, offsetHeight: h } = panel;
		const left = anchor.right + GAP + w > window.innerWidth ? anchor.left - GAP - w : anchor.right + GAP;
		const top = anchor.top + h > window.innerHeight ? anchor.bottom - h : anchor.top;
		pos = { left: Math.max(0, left), top: Math.max(0, top) };
	});
</script>

<svelte:window onscrollcapture={hide} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<svelte:element this={tag} class={className} onpointerenter={show} onpointerleave={hide} {onclick}>
	{@render children()}
</svelte:element>

{#if anchor && stats}
	<div
		bind:this={panel}
		class="pointer-events-none fixed z-50 w-64 rounded border border-gray-600 bg-gray-900 p-2 text-xs shadow-lg"
		style="left: {pos.left}px; top: {pos.top}px"
		role="tooltip"
		data-testid="card-hover"
	>
		<p class="mb-1 font-semibold text-gray-200">{card?.name} <span class="font-normal text-gray-400">{stats.header}</span></p>
		{#each stats.lines as line}
			<p class="font-mono text-gray-300">{line}</p>
		{/each}
	</div>
{/if}
