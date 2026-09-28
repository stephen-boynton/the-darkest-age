<script lang="ts">
	import {
		addActionEffect,
		canonicalCardToDraft,
		errorsForField,
		moveActionEffect,
		removeActionEffect,
		type CardDraft,
		type EffectDraft,
		type SynergyModeDraft,
		PARAM_FIELDS,
	} from '../card-draft';
	import type { ArtTuple } from '../api';
	import type { EffectType } from '../types';
	import { slugify } from '../slug';
	import { SUPPORTED_COLOURS, type CanonicalCard } from '../canonical-card';
	import { ALL_EFFECT_TYPES, CONDITION_TYPES } from '../types';
	import ArtPicker from './ArtPicker.svelte';

	let {
		draft = $bindable(),
		errors = [],
		families = [],
	}: {
		draft: CardDraft;
		errors?: { field: string; message: string }[];
		families?: ArtTuple[];
	} = $props();

	let editId = $state(false);
	let showRawJson = $state(false);
	let rawJson = $state('');
	let rawJsonError = $state('');

	const errorList = (field: string) => errorsForField(errors, field);
	const fieldErrors = (field: string) =>
		errorList(field).length > 0
			? `<ul class="list-disc pl-4">${errorList(field).map((m) => `<li>${m}</li>`).join('')}</ul>`
			: '';

	function slugOnBlur() {
		if (!draft.idEdited) draft.id = slugify(draft.name);
	}

	/** Synergy mode shows its fallback effect fields only when the fallback is enabled and none is held. */
	const showsFallback = () => draft.synergyFallbackEnabled && !draft.synergy.heldFallback;

	function effectParams(effect: EffectDraft, prefix: string) {
		return PARAM_FIELDS[effect.effectType].map((field) => ({ field, errors: errorList(`${prefix}.params.${field}`) }));
	}

	function onEffectTypeChange(effect: EffectDraft, event: Event) {
		const type = (event.target as HTMLSelectElement).value as EffectType;
		effect.effectType = type;
		effect.params = {};
		for (const field of PARAM_FIELDS[type]) {
			if (field === 'target') effect.params.target = '';
			else if (field === 'status_type') effect.params.status_type = '';
			else effect.params[field] = 1;
		}
	}

	function addCondition(mode: SynergyModeDraft) {
		mode.conditions = [...mode.conditions, { type: 'self_hp_below', threshold: 0.5 }];
	}
	function removeCondition(mode: SynergyModeDraft, index: number) {
		mode.conditions = mode.conditions.filter((_, i) => i !== index);
	}
	function applyRawJson() {
		rawJsonError = '';
		try {
			const parsed = JSON.parse(rawJson) as CanonicalCard;
			const next = canonicalCardToDraft(parsed);
			Object.assign(draft, next);
			showRawJson = false;
		} catch (e) {
			rawJsonError = (e as Error).message;
		}
	}
</script>

<dl class="sr-only" data-testid="error-count">{errors.length}</dl>
{#each errors as error}
	<!-- invisible markers used by tests; visible errors render under fields -->
	<span hidden data-error-field={error.field}>{error.message}</span>
{/each}

{#if errorList('modes').length > 0}
	<div class="rounded border border-red-500/50 bg-red-500/10 px-3 py-2 text-sm text-red-300" data-testid="modes-error">
		{@html fieldErrors('modes')}
	</div>
{/if}

<div class="space-y-4">
	<!-- Identity -->
	<fieldset class="space-y-3 rounded-lg border border-gray-700 p-4">
		<legend class="px-1 text-xs font-semibold uppercase tracking-wide text-gray-400">Card</legend>

		<div>
			<label class="block text-xs font-semibold uppercase tracking-wide text-gray-400" for="card-name">Name</label>
			<input
				id="card-name"
				class="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-2 py-1.5 text-sm"
				bind:value={draft.name}
				onblur={slugOnBlur}
			/>
			{#if errorList('name').length}
				<p class="mt-1 text-xs text-red-400" data-testid="name-error">{errorList('name').join('; ')}</p>
			{/if}
		</div>

		<div>
			<label class="block text-xs font-semibold uppercase tracking-wide text-gray-400" for="card-id">ID</label>
			{#if editId}
				<input
					id="card-id"
					class="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-2 py-1.5 text-sm"
					bind:value={draft.id}
					oninput={() => (draft.idEdited = true)}
				/>
				<button
					type="button"
					class="mt-1 text-xs text-gray-400 underline"
					onclick={() => {
						draft.idEdited = false;
						editId = false;
					}}>re-enable auto-slug</button
				>
			{:else}
				<input id="card-id" readonly class="mt-1 w-full rounded border border-gray-700 bg-gray-900 px-2 py-1.5 text-sm text-gray-400" bind:value={draft.id} />
				<button type="button" class="mt-1 text-xs text-gray-400 underline" onclick={() => (editId = true)}>Edit ID</button>
			{/if}
			{#if errorList('id').length}
				<p class="mt-1 text-xs text-red-400" data-testid="id-error">{errorList('id').join('; ')}</p>
			{/if}
		</div>

		<div>
			<label class="block text-xs font-semibold uppercase tracking-wide text-gray-400" for="card-colour">Colour</label>
			<select id="card-colour" class="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-2 py-1.5 text-sm" bind:value={draft.colour}>
				{#each SUPPORTED_COLOURS as colour}
					<option value={colour}>{colour}</option>
				{/each}
			</select>
			{#if errorList('colour').length}
				<p class="mt-1 text-xs text-red-400" data-testid="colour-error">{errorList('colour').join('; ')}</p>
			{/if}
		</div>

		<label class="flex items-center gap-2 text-sm">
			<input type="checkbox" bind:checked={draft.exhaust} />
			Exhaust (discard after play)
		</label>
	</fieldset>

	<!-- Mode picker: two independent checkboxes -->
	<fieldset class="rounded-lg border border-gray-700 p-4">
		<legend class="px-1 text-xs font-semibold uppercase tracking-wide text-gray-400">Modes</legend>
		<div class="flex gap-6">
			<label class="flex items-center gap-2 text-sm">
				<input type="checkbox" bind:checked={draft.actionEnabled} />
				Enable Action mode
			</label>
			<label class="flex items-center gap-2 text-sm">
				<input type="checkbox" bind:checked={draft.synergyEnabled} />
				Enable Synergy mode
			</label>
		</div>

		{#if draft.actionEnabled}
			{@render ActionSection()}
		{/if}
		{#if draft.synergyEnabled}
			{@render SynergySection(draft.synergy)}
		{/if}
	</fieldset>

	<!-- Art picker -->
	<fieldset class="rounded-lg border border-gray-700 p-4">
		<legend class="px-1 text-xs font-semibold uppercase tracking-wide text-gray-400">Art</legend>
		<ArtPicker bind:artFamily={draft.artFamily} bind:artTier={draft.artTier} {families} />
	</fieldset>

	<!-- Raw JSON fallback -->
	<div>
		<button type="button" class="text-xs text-gray-400 underline" onclick={() => { showRawJson = !showRawJson; rawJson = JSON.stringify(draft, null, 2); }}>
			{showRawJson ? 'Hide' : 'Show'} raw JSON
		</button>
		{#if showRawJson}
			<textarea class="mt-2 h-64 w-full rounded border border-gray-600 bg-gray-900 p-2 font-mono text-xs" bind:value={rawJson}></textarea>
			<button type="button" class="mt-1 rounded bg-gray-700 px-3 py-1 text-xs" onclick={applyRawJson}>Apply JSON</button>
			{#if rawJsonError}<p class="mt-1 text-xs text-red-400">{rawJsonError}</p>{/if}
		{/if}
	</div>
</div>

{#snippet CostField(prefix: string, mode: { cost: number })}
	<div>
		<label class="block text-xs text-gray-400" for={`${prefix}-cost`}>Cost</label>
		<input id={`${prefix}-cost`} type="number" class="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-2 py-1 text-sm" bind:value={mode.cost} min="0" />
		{#if errorList(`${prefix}.cost`).length}
			<p class="mt-1 text-xs text-red-400">{errorList(`${prefix}.cost`).join('; ')}</p>
		{/if}
	</div>
{/snippet}

<!-- One plain effect's type select and params. `prefix` is its error path (e.g. action.effects[1]); `idPrefix` keeps element ids unique. -->
{#snippet EffectFields(effect: EffectDraft, prefix: string, idPrefix: string, typeLabel: string)}
	<div class="grid grid-cols-2 gap-3">
		<div>
			<label class="block text-xs text-gray-400" for={`${idPrefix}-effect-type`}>{typeLabel}</label>
			<select id={`${idPrefix}-effect-type`} class="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-2 py-1 text-sm" value={effect.effectType} onchange={(e) => onEffectTypeChange(effect, e)}>
				{#each ALL_EFFECT_TYPES as type}
					<option value={type}>{type}</option>
				{/each}
			</select>
			{#if errorList(`${prefix}.effect_type`).length}
				<p class="mt-1 text-xs text-red-400">{errorList(`${prefix}.effect_type`).join('; ')}</p>
			{/if}
		</div>
		{#each effectParams(effect, prefix) as { field, errors: fieldErrs } (field)}
			<div>
				<label class="block text-xs text-gray-400" for={`${idPrefix}-${field}`}>{field}</label>
				{#if field === 'target'}
					<select id={`${idPrefix}-${field}`} class="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-2 py-1 text-sm" bind:value={effect.params[field]}>
						<option value="">(default: self)</option>
						<option value="self">self</option>
						<option value="enemy">enemy</option>
					</select>
				{:else if field === 'status_type'}
					<input id={`${idPrefix}-${field}`} type="text" class="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-2 py-1 text-sm" bind:value={effect.params[field]} />
				{:else}
					<input id={`${idPrefix}-${field}`} type="number" class="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-2 py-1 text-sm" bind:value={effect.params[field]} />
				{/if}
				{#if fieldErrs.length}
					<p class="mt-1 text-xs text-red-400">{fieldErrs.join('; ')}</p>
				{/if}
			</div>
		{/each}
	</div>
{/snippet}

{#snippet ActionSection()}
	<div class="mt-3 rounded border border-gray-700/70 bg-gray-900/40 p-3" data-testid="action-section">
		<h4 class="mb-2 text-sm font-semibold">Action mode</h4>
		<div class="grid grid-cols-2 gap-3">
			{@render CostField('action', draft.action)}
		</div>

		<!-- Ordered effect list: effects fire top to bottom -->
		<div class="mt-3">
			<div class="flex items-center justify-between">
				<span class="text-xs font-semibold uppercase tracking-wide text-gray-400">Effects (in order)</span>
				<button type="button" class="rounded bg-gray-700 px-2 py-0.5 text-xs" onclick={() => addActionEffect(draft)}>+ Add effect</button>
			</div>
			{#if errorList('action.effects').length}
				<p class="mt-1 text-xs text-red-400" data-testid="action-effects-error">{errorList('action.effects').join('; ')}</p>
			{/if}
			{#each draft.action.effects as item, i}
				{@const prefix = `action.effects[${i}]`}
				<div class="mt-2 rounded border border-gray-700 p-2" data-testid={`action-effect-${i}`}>
					<div class="mb-2 flex items-center gap-1">
						<span class="text-xs text-gray-400">{i + 1}.</span>
						<button type="button" class="ml-auto rounded px-2 py-0.5 text-xs hover:bg-gray-700 disabled:opacity-30" aria-label={`Move effect ${i + 1} up`} disabled={i === 0} onclick={() => moveActionEffect(draft, i, i - 1)}>↑</button>
						<button type="button" class="rounded px-2 py-0.5 text-xs hover:bg-gray-700 disabled:opacity-30" aria-label={`Move effect ${i + 1} down`} disabled={i === draft.action.effects.length - 1} onclick={() => moveActionEffect(draft, i, i + 1)}>↓</button>
						<button type="button" class="rounded px-2 py-0.5 text-xs text-red-400 hover:bg-red-500/10" aria-label={`Remove effect ${i + 1}`} onclick={() => removeActionEffect(draft, i)}>Remove</button>
					</div>
					{#if item.kind === 'effect'}
						{@render EffectFields(item, prefix, `action-effects-${i}`, `Effect ${i + 1} type`)}
					{:else}
						<pre class="overflow-x-auto rounded bg-gray-950 p-2 font-mono text-xs text-gray-300">{JSON.stringify(item.effect)}</pre>
					{/if}
					{#if errorList(prefix).length}
						<p class="mt-1 text-xs text-red-400">{errorList(prefix).join('; ')}</p>
					{/if}
				</div>
			{/each}
		</div>
	</div>
{/snippet}

{#snippet SynergySection(mode: SynergyModeDraft)}
	<div class="mt-3 rounded border border-gray-700/70 bg-gray-900/40 p-3" data-testid="synergy-section">
		<h4 class="mb-2 text-sm font-semibold">Synergy mode</h4>

		{#if mode.heldFallback}
			<div class="mb-2 rounded border border-red-500/50 bg-red-500/10 p-2" data-testid="held-fallback">
				<pre class="overflow-x-auto font-mono text-xs text-gray-300">{JSON.stringify(mode.heldFallback)}</pre>
				<p class="mt-1 text-xs text-red-400">{errorList('synergy.fallback').join('; ')}</p>
				<button type="button" class="mt-1 rounded bg-gray-700 px-2 py-0.5 text-xs" onclick={() => delete mode.heldFallback}>Discard loaded fallback</button>
			</div>
		{:else}
			<label class="mb-2 flex items-center gap-2 text-sm">
				<input type="checkbox" bind:checked={draft.synergyFallbackEnabled} />
				Fallback effect (fires at the chosen target if the slot expires unpaired)
			</label>
		{/if}

		<div class="grid grid-cols-2 gap-3">
			{@render CostField('synergy', mode)}
		</div>

		{#if showsFallback()}
			<div class="mt-2">
				{@render EffectFields(mode, 'synergy', 'synergy', 'Fallback effect type')}
			</div>
		{/if}

		<div class="mt-3">
			<label class="block text-xs text-gray-400" for="synergy-expires">Expires after turn</label>
			<input id="synergy-expires" type="number" class="mt-1 w-24 rounded border border-gray-600 bg-gray-800 px-2 py-1 text-sm" bind:value={draft.synergyExpires} min="0" />
		</div>

		<!-- Conditions editor (synergy only) -->
		<div class="mt-3">
			<div class="flex items-center justify-between">
				<span class="text-xs font-semibold uppercase tracking-wide text-gray-400">Conditions</span>
				<button type="button" class="rounded bg-gray-700 px-2 py-0.5 text-xs" onclick={() => addCondition(mode)}>+ Add condition</button>
			</div>
			{#each mode.conditions as condition, i}
				{@const condErrors = [...errorList(`synergy.conditions[${i}].type`), ...errorList(`synergy.conditions[${i}].params.threshold`)]}
				<div class="mt-2 flex flex-wrap items-end gap-2 rounded border border-gray-700 p-2" data-testid={`condition-${i}`}>
					<select class="rounded border border-gray-600 bg-gray-800 px-2 py-1 text-sm" bind:value={condition.type}>
						{#each CONDITION_TYPES as t}
							<option value={t}>{t}</option>
						{/each}
					</select>
					{#if condition.type === 'self_hp_below' || condition.type === 'target_hp_below'}
						<label class="text-xs text-gray-400">threshold
							<input type="number" step="0.05" min="0" max="1" class="ml-1 w-20 rounded border border-gray-600 bg-gray-800 px-1 py-1 text-sm" bind:value={condition.threshold} />
						</label>
					{:else if condition.type === 'self_has_status'}
						<label class="text-xs text-gray-400">status
							<input type="text" class="ml-1 w-28 rounded border border-gray-600 bg-gray-800 px-1 py-1 text-sm" bind:value={condition.status} />
						</label>
					{:else if condition.type === 'ally_has_synergy_staged'}
						<label class="text-xs text-gray-400">color (optional)
							<input type="text" class="ml-1 w-24 rounded border border-gray-600 bg-gray-800 px-1 py-1 text-sm" bind:value={condition.color} />
						</label>
					{/if}
					<button type="button" class="ml-auto rounded px-2 py-1 text-xs text-red-400 hover:bg-red-500/10" onclick={() => removeCondition(mode, i)}>Remove</button>
					{#if condErrors.length}
						<p class="w-full text-xs text-red-400">{condErrors.join('; ')}</p>
					{/if}
				</div>
			{/each}
		</div>

		<!-- Combo effect editor (synergy only) -->
		<div class="mt-3">
			{#if mode.heldCombo}
				<div class="rounded border border-red-500/50 bg-red-500/10 p-2" data-testid="held-combo">
					<pre class="overflow-x-auto font-mono text-xs text-gray-300">{JSON.stringify(mode.heldCombo)}</pre>
					<button type="button" class="mt-1 rounded bg-gray-700 px-2 py-0.5 text-xs" onclick={() => delete mode.heldCombo}>Discard loaded combo effect</button>
				</div>
			{:else}
				<label class="flex items-center gap-2 text-sm">
					<input type="checkbox" bind:checked={mode.comboEnabled} />
					Combo effect (required: fires when an ally pairs with this card)
				</label>
			{/if}
			{#if errorList('synergy.combo').length}
				<p class="mt-1 text-xs text-red-400">{errorList('synergy.combo').join('; ')}</p>
			{/if}
			{#if mode.comboEnabled && !mode.heldCombo}
				<div class="mt-2 grid grid-cols-2 gap-3">
					<div>
						<label class="block text-xs text-gray-400" for="combo-effect-type">Combo effect type</label>
						<select id="combo-effect-type" class="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-2 py-1 text-sm" bind:value={mode.comboEffectType} onchange={() => (mode.comboParams = {})}>
							{#each ALL_EFFECT_TYPES as type}
								<option value={type}>{type}</option>
							{/each}
						</select>
						{#if errorList('synergy.combo.effect_type').length}
							<p class="mt-1 text-xs text-red-400">{errorList('synergy.combo.effect_type').join('; ')}</p>
						{/if}
					</div>
					{#each PARAM_FIELDS[mode.comboEffectType] as field (field)}
						<div>
							<label class="block text-xs text-gray-400" for={`combo-${field}`}>{field}</label>
							{#if field === 'status_type'}
								<input id={`combo-${field}`} type="text" class="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-2 py-1 text-sm" bind:value={mode.comboParams[field]} />
							{:else if field === 'target'}
								<select id={`combo-${field}`} class="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-2 py-1 text-sm" bind:value={mode.comboParams[field]}>
									<option value="">(default: self)</option>
									<option value="self">self</option>
									<option value="enemy">enemy</option>
								</select>
							{:else}
								<input id={`combo-${field}`} type="number" class="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-2 py-1 text-sm" bind:value={mode.comboParams[field]} />
							{/if}
							{#if errorList(`synergy.combo.params.${field}`).length}
								<p class="mt-1 text-xs text-red-400">{errorList(`synergy.combo.params.${field}`).join('; ')}</p>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</div>
	</div>
{/snippet}
