<script lang="ts">
	// Live class preview: what a class card shows, drawn from the draft as typed.
	import { classImageUrl } from '../../../../content/art.js';
	import { classPlaceholder } from '../../../../content/classes.js';
	import { draftTraitText, type ClassDraft } from '../class-draft';
	import ClassImage from './ClassImage.svelte';

	let { draft }: { draft: ClassDraft } = $props();

	const name = $derived(draft.name.trim() || 'Unnamed class');
	const placeholder = $derived(classPlaceholder({ id: draft.id, name: draft.name || draft.id }));
	const initiative = $derived(/^-?\d+$/.test(draft.initiativeBonus.trim()) ? Number(draft.initiativeBonus) : null);
	const signed = $derived(initiative === null ? '?' : initiative < 0 ? `−${-initiative}` : `+${initiative}`);
	const show = (value: string) => value.trim() || '?';
	const traitText = $derived(draftTraitText(draft));
</script>

<div class="rounded-lg border border-gray-700 bg-gray-800/50 p-4" data-testid="class-preview">
	<h3 class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">Live Preview</h3>
	<ClassImage url={classImageUrl(draft.largeImage.trim() || undefined)} {placeholder} alt="{name} large image" size="large" />
	<div class="mt-3 flex items-center gap-3">
		<ClassImage url={classImageUrl(draft.smallImage.trim() || undefined)} {placeholder} alt="{name} small image" size="small" />
		<div>
			<div class="text-lg font-bold">{name}</div>
			{#if draft.classType}<span class="rounded bg-gray-700 px-1.5 py-0.5 text-xs capitalize text-gray-300">{draft.classType}</span>{/if}
		</div>
	</div>
	<p class="mt-2 text-sm text-gray-400">{draft.description}</p>
	{#if traitText}
		<p class="mt-2 text-sm text-amber-300" data-testid="class-preview-trait"><b>{draft.traitName.trim() || 'Unnamed trait'}</b> — {traitText}</p>
	{/if}
	<div class="mt-3 flex flex-wrap gap-2 text-xs text-gray-300" data-testid="class-preview-stats">
		<span class="rounded bg-gray-700 px-1.5 py-0.5">HP {show(draft.maxHp)}</span>
		<span class="rounded bg-gray-700 px-1.5 py-0.5">{draft.energyName.trim() || 'Energy'} {show(draft.energy)}</span>
		<span class="rounded bg-gray-700 px-1.5 py-0.5">Draw {show(draft.handDraw)}</span>
		<span class="rounded bg-gray-700 px-1.5 py-0.5">Initiative {signed}</span>
	</div>
</div>
