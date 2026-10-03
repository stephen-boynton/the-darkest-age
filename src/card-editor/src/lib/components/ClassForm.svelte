<script lang="ts">
	// Class editor form. Numbers are typed as text and never clamped: the draft
	// validator reports what's wrong. The id auto-slugs from the name until the
	// class is first saved, then locks, because mode specs name class ids in code.
	import { classImageUrl } from '../../../../content/art.js';
	import { CLASS_TYPES, classPlaceholder } from '../../../../content/classes.js';
	import { TRAIT_KINDS, type TraitKind } from '../../../../rules/traits.js';
	import type { ClassDraft } from '../class-draft';
	import type { FieldError } from '../types';
	import { slugify } from '../slug';
	import ClassImage from './ClassImage.svelte';
	import PortraitPicker from './PortraitPicker.svelte';

	let {
		draft = $bindable(),
		errors = [],
		decks = [],
		portraits = [],
		idLocked = false,
	}: {
		draft: ClassDraft;
		errors?: FieldError[];
		/** Every canonical deck, for the default-deck select. */
		decks?: { id: string; name: string }[];
		/** Every portrait filename in src/art/portraits/, for the image pickers. */
		portraits?: string[];
		idLocked?: boolean;
	} = $props();

	const errorsFor = (field: string) => errors.filter((e) => e.field === field).map((e) => e.message);
	const placeholder = $derived(classPlaceholder({ id: draft.id, name: draft.name || draft.id }));
	const TRAIT_LABELS: Record<TraitKind, string> = { startingBlock: 'Starting block', firstDamageImmunity: 'First-damage immunity' };
	const missingDeck = $derived(draft.defaultDeck !== '' && !decks.some((d) => d.id === draft.defaultDeck));

	function onNameBlur() {
		if (!draft.idEdited && !idLocked && draft.name) draft.id = slugify(draft.name);
	}

	const input = 'w-full rounded border border-gray-700 bg-gray-900 px-3 py-1.5 text-sm';
	const label = 'block text-xs text-gray-400';
</script>

{#snippet fieldErrors(field: string)}
	{#each errorsFor(field) as message}<p class="mt-0.5 text-xs text-red-400" data-error-field={field}>{message}</p>{/each}
{/snippet}

{#snippet numberField(field: 'maxHp' | 'energy' | 'handDraw' | 'initiativeBonus', text: string)}
	<div>
		<label class={label} for="class-{field}">{text}</label>
		<input id="class-{field}" class={input} inputmode="numeric" bind:value={draft[field]} />
		{@render fieldErrors(field)}
	</div>
{/snippet}

<div class="space-y-3 rounded border border-gray-700 bg-gray-800/40 p-4">
	<div>
		<label class={label} for="class-name">Name</label>
		<input id="class-name" class={input} bind:value={draft.name} onblur={onNameBlur} />
		{@render fieldErrors('name')}
	</div>
	<div>
		<label class={label} for="class-id">ID{idLocked ? ' (locked once saved)' : ''}</label>
		<input id="class-id" class="{input} font-mono disabled:opacity-60" bind:value={draft.id} disabled={idLocked} oninput={() => (draft.idEdited = draft.id !== '')} />
		{@render fieldErrors('id')}
	</div>
	<div>
		<label class={label} for="class-description">Description</label>
		<textarea id="class-description" class={input} rows="2" bind:value={draft.description}></textarea>
		{@render fieldErrors('description')}
	</div>
	<fieldset class="text-sm">
		<legend class="mb-1 text-xs text-gray-400">Class type</legend>
		<div class="flex gap-4">
			{#each CLASS_TYPES as type}
				<label class="flex items-center gap-1">
					<input type="radio" name="class-type" value={type} bind:group={draft.classType} />
					{type}
				</label>
			{/each}
		</div>
		{@render fieldErrors('classType')}
	</fieldset>
	<div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
		{@render numberField('maxHp', 'Max HP')}
		{@render numberField('energy', 'Energy')}
		{@render numberField('handDraw', 'Hand draw')}
		{@render numberField('initiativeBonus', 'Initiative bonus')}
	</div>
	<div>
		<label class={label} for="class-energyName">Energy name</label>
		<input id="class-energyName" class={input} placeholder="Energy" bind:value={draft.energyName} />
	</div>
	<div class="space-y-2">
		<div>
			<label class={label} for="class-traitKind">Trait</label>
			<select id="class-traitKind" class={input} bind:value={draft.traitKind}>
				<option value="">None</option>
				{#each TRAIT_KINDS as kind}
					<option value={kind}>{TRAIT_LABELS[kind]}</option>
				{/each}
			</select>
		</div>
		{#if draft.traitKind !== ''}
			<div class="grid grid-cols-2 gap-3">
				<div>
					<label class={label} for="class-traitName">Trait name</label>
					<input id="class-traitName" class={input} placeholder="Bulwark" bind:value={draft.traitName} />
					{@render fieldErrors('traitName')}
				</div>
				{#if draft.traitKind === 'startingBlock'}
					<div>
						<label class={label} for="class-traitAmount">Starting block</label>
						<input id="class-traitAmount" class={input} inputmode="numeric" bind:value={draft.traitAmount} />
						{@render fieldErrors('traitAmount')}
					</div>
				{/if}
			</div>
		{/if}
	</div>
	<div>
		<label class={label} for="class-defaultDeck">Default deck</label>
		<select id="class-defaultDeck" class={input} bind:value={draft.defaultDeck}>
			<option value="" disabled>Pick a deck…</option>
			{#if missingDeck}<option value={draft.defaultDeck}>{draft.defaultDeck}</option>{/if}
			{#each decks as deck (deck.id)}
				<option value={deck.id}>{deck.name} ({deck.id})</option>
			{/each}
		</select>
		{@render fieldErrors('defaultDeck')}
	</div>
	{#each [['smallImage', 'Small image', 'small'], ['largeImage', 'Large image', 'large']] as const as [field, text, size]}
		<div class="flex items-start gap-3">
			<div class="flex-1">
				<label class={label} for="class-{field}">{text}</label>
				<PortraitPicker id="class-{field}" bind:value={draft[field]} {portraits} />
				{@render fieldErrors(field)}
			</div>
			<div class={size === 'small' ? 'w-24' : 'w-40'}>
				<ClassImage url={classImageUrl(draft[field].trim() || undefined)} {placeholder} alt="{text} preview" {size} note testid="class-{field}-preview" />
			</div>
		</div>
	{/each}
</div>
