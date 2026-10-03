<script lang="ts">
	// Balance Lab run form: two teams of AI seats, the seeds to play, and the
	// run button with its progress. Edits a BalanceDraft; BalanceLab runs it.
	import { AI_PROFILES, DEFAULT_AI_PROFILE } from '../../../../rules/ai-profiles.js';
	import type { AiProfileId, BattleOpening } from '../../../../rules/types.js';
	import type { BalanceRequest } from '../../../../sim/balance.js';
	import { gamesInDraft, requestToDraft, type BalanceDraft } from '../balance-draft';
	import type { RunState } from '../balance-store';
	import type { FieldError } from '../types';

	let {
		draft = $bindable(),
		errors = [],
		classes,
		decks,
		presets,
		run,
		onrun,
		oncancel,
	}: {
		draft: BalanceDraft;
		errors?: FieldError[];
		classes: Array<{ id: string; name: string; defaultDeck: string }>;
		decks: Array<{ id: string; name: string }>;
		presets: Record<string, BalanceRequest>;
		/** The run in flight or just finished, if any. */
		run: RunState | null;
		onrun: () => void;
		oncancel: () => void;
	} = $props();

	const profiles = Object.keys(AI_PROFILES) as AiProfileId[];
	const running = $derived(run?.status === 'running');
	const errorsFor = (field: string) => errors.filter((e) => e.field === field).map((e) => e.message);
	const deckName = (id: string) => decks.find((d) => d.id === id)?.name ?? id;
	const defaultDeckOf = (classId: string) => classes.find((c) => c.id === classId)?.defaultDeck ?? '';

	let advanced = $state(false);

	function loadPreset(name: string) {
		const request = presets[name];
		if (request) {
			// In place, so the parent's draft follows whether or not it binds.
			const loaded = requestToDraft(request);
			if (loaded.comboScope === undefined) delete draft.comboScope;
			if (loaded.opening === undefined) delete draft.opening;
			Object.assign(draft, loaded);
			advanced = draft.seedsFrom !== 0 || draft.comboScope !== undefined;
		}
	}

	function addSeat(team: 0 | 1) {
		draft.teams[team].push({ classId: classes[0]?.id ?? '', aiProfile: DEFAULT_AI_PROFILE });
	}

	function setDeck(team: 0 | 1, index: number, deckId: string) {
		const seat = draft.teams[team][index]!;
		if (deckId === '') delete seat.deckId;
		else seat.deckId = deckId;
	}

	function setComboScope(value: string) {
		if (value === 'team' || value === 'any') draft.comboScope = value;
		else delete draft.comboScope;
	}

	/** The opening select's options: `initiative`, `first:<team>` or `surprise:<team>`, mapped by `setOpening`. */
	const OPENINGS: Array<{ value: string; label: string; hint: string }> = [
		{ value: 'initiative', label: 'Initiative roll (PvP)', hint: 'Everyone rolls initiative, every round.' },
		{ value: 'first:0', label: 'Team 0 goes first (PvE / co-op)', hint: 'Everyone rolls; all of team 0 acts in its rolled order, then team 1. Plain rolls from round 2.' },
		{ value: 'first:1', label: 'Team 1 goes first', hint: 'Everyone rolls; all of team 1 acts in its rolled order, then team 0. Plain rolls from round 2.' },
		{ value: 'surprise:0', label: 'Team 0 surprises', hint: 'Team 1 skips round 1; everyone rolls from round 2.' },
		{ value: 'surprise:1', label: 'Team 1 surprises', hint: 'Team 0 skips round 1; everyone rolls from round 2.' },
	];

	function openingValue(opening: BattleOpening | undefined): string {
		if (opening === undefined || opening.kind === 'initiative') return 'initiative';
		return `${opening.kind === 'teamFirst' ? 'first' : 'surprise'}:${opening.team}`;
	}

	function setOpening(value: string) {
		const [kind, team] = value.split(':');
		if (kind === 'first') draft.opening = { kind: 'teamFirst', team: Number(team) };
		else if (kind === 'surprise') draft.opening = { kind: 'surprise', team: Number(team) };
		else delete draft.opening;
	}

	const opening = $derived(OPENINGS.find((o) => o.value === openingValue(draft.opening)));

	const input = 'rounded border border-gray-700 bg-gray-900 px-2 py-1 text-sm';
	const hint = 'text-xs text-gray-500';
</script>

{#snippet fieldErrors(field: string)}
	{#each errorsFor(field) as message}<p class="mt-0.5 text-xs text-red-400" data-error-field={field}>{message}</p>{/each}
{/snippet}

<div class="space-y-4">
	<div class="flex flex-wrap items-end gap-4">
		<div>
			<label class="block text-sm" for="balance-preset">Load preset</label>
			<select id="balance-preset" class={input} value="" onchange={(e) => { loadPreset(e.currentTarget.value); e.currentTarget.value = ''; }} disabled={running}>
				<option value="">Choose…</option>
				{#each Object.keys(presets) as name (name)}<option value={name}>{name}</option>{/each}
			</select>
		</div>
		<div class="grow">
			<label class="block text-sm" for="balance-name">Matchup name</label>
			<input id="balance-name" class="{input} w-full" bind:value={draft.name} placeholder="e.g. Warden vs Spider Queen" />
			{@render fieldErrors('name')}
		</div>
		<label class="flex items-center gap-2 text-sm">
			<input type="checkbox" bind:checked={draft.bothProfiles} />
			Run under both AI profiles
		</label>
	</div>
	{#if draft.bothProfiles}<p class={hint}>Plays the seats once with every seat on <code>rules</code> and once on <code>planner</code>, side by side — tells a skill-floor problem from an overpowered class.</p>{/if}

	<div class="grid gap-4 md:grid-cols-2">
		{#each [0, 1] as const as team (team)}
			<section class="rounded border border-gray-700 bg-gray-800/40 p-3" data-testid="team-{team}">
				<h3 class="mb-2 text-sm font-semibold">Team {team}</h3>
				<ul class="space-y-2">
					{#each draft.teams[team] as seat, index (index)}
						{@const at = `Team ${team} seat ${index + 1}`}
						<li class="flex flex-wrap items-center gap-2">
							<select class={input} aria-label="{at} class" bind:value={seat.classId}>
								{#each classes as klass (klass.id)}<option value={klass.id}>{klass.name}</option>{/each}
								{#if !classes.some((c) => c.id === seat.classId)}<option value={seat.classId}>{seat.classId || '(none)'}</option>{/if}
							</select>
							<select class={input} aria-label="{at} deck" value={seat.deckId ?? ''} onchange={(e) => setDeck(team, index, e.currentTarget.value)}>
								<option value="">class default ({deckName(defaultDeckOf(seat.classId))})</option>
								{#each decks as deck (deck.id)}<option value={deck.id}>{deck.name}</option>{/each}
								{#if seat.deckId !== undefined && !decks.some((d) => d.id === seat.deckId)}<option value={seat.deckId}>{seat.deckId}</option>{/if}
							</select>
							{#if !draft.bothProfiles}
								<select class={input} aria-label="{at} AI profile" bind:value={seat.aiProfile}>
									{#each profiles as profile (profile)}<option value={profile}>{profile}</option>{/each}
								</select>
							{/if}
							<button type="button" class="rounded px-2 py-0.5 text-xs text-red-400 hover:bg-red-500/20" aria-label="Remove {at.toLowerCase()}" onclick={() => draft.teams[team].splice(index, 1)}>✕</button>
							{@render fieldErrors(`teams.${team}.${index}.classId`)}
							{@render fieldErrors(`teams.${team}.${index}.deckId`)}
							{@render fieldErrors(`teams.${team}.${index}.aiProfile`)}
						</li>
					{/each}
				</ul>
				<button type="button" class="mt-2 rounded bg-gray-700 px-3 py-1 text-xs hover:bg-gray-600" onclick={() => addSeat(team)}>+ Add seat</button>
				{@render fieldErrors(`teams.${team}`)}
			</section>
		{/each}
	</div>

	<div>
		<div class="flex flex-wrap items-center gap-2">
			<label class="text-sm" for="balance-opening">Opening round</label>
			<select id="balance-opening" class={input} value={openingValue(draft.opening)} onchange={(e) => setOpening(e.currentTarget.value)}>
				{#each OPENINGS as option (option.value)}<option value={option.value}>{option.label}</option>{/each}
				{#if !opening}<option value={openingValue(draft.opening)}>{openingValue(draft.opening)}</option>{/if}
			</select>
		</div>
		{#if opening}<p class={hint} data-testid="opening-hint">{opening.hint}</p>{/if}
		{@render fieldErrors('opening')}
	</div>

	<div>
		<div class="flex flex-wrap items-center gap-2">
			<label class="text-sm" for="balance-seeds">Seeds</label>
			<input id="balance-seeds" type="number" min="1" class="{input} w-24" bind:value={draft.seedCount} />
			<span class="text-sm text-gray-300" data-testid="games-count">= {gamesInDraft(draft)} games</span>
		</div>
		<p class={hint}>Each seed is played twice, the second time with the teams' seats swapped{draft.bothProfiles ? ', under each AI profile' : ''}.</p>
		{@render fieldErrors('seedCount')}
	</div>

	<details bind:open={advanced} class="text-sm">
		<summary class="cursor-pointer text-gray-400">Advanced</summary>
		<div class="mt-2 flex flex-wrap gap-4">
			<div>
				<label class="block" for="balance-from">Seed start</label>
				<input id="balance-from" type="number" min="0" class="{input} w-24" bind:value={draft.seedsFrom} />
				{@render fieldErrors('seedsFrom')}
			</div>
			<div>
				<label class="block" for="balance-turn-cap">Turn cap</label>
				<input id="balance-turn-cap" type="number" min="1" class="{input} w-24" bind:value={draft.turnCap} />
				<p class={hint}>A battle past this round is a turn-cap draw.</p>
				{@render fieldErrors('turnCap')}
			</div>
			<div>
				<label class="block" for="balance-combo-scope">Combo scope</label>
				<select id="balance-combo-scope" class={input} value={draft.comboScope ?? ''} onchange={(e) => setComboScope(e.currentTarget.value)}>
					<option value="">from settings</option>
					<option value="team">team</option>
					<option value="any">any</option>
				</select>
			</div>
		</div>
	</details>

	<div class="flex flex-wrap items-center gap-3">
		{#if running}
			<button type="button" class="rounded bg-red-700 px-4 py-1.5 text-sm font-semibold hover:bg-red-600" onclick={oncancel}>Cancel</button>
		{:else}
			<button type="button" class="rounded bg-green-600 px-4 py-1.5 text-sm font-semibold hover:bg-green-500 disabled:opacity-40" disabled={errors.length > 0} onclick={onrun}>Run</button>
		{/if}
		{#if run}
			<div class="flex grow items-center gap-2" data-testid="run-progress">
				<div class="h-2 grow overflow-hidden rounded bg-gray-800" role="progressbar" aria-label="Games played" aria-valuemin={0} aria-valuemax={run.total} aria-valuenow={run.done}>
					<div class="h-full rounded bg-indigo-500 transition-[width]" style="width: {run.total === 0 ? 0 : (run.done / run.total) * 100}%"></div>
				</div>
				<span class="text-xs tabular-nums text-gray-400">{run.done} / {run.total} games</span>
				{#if run.status === 'cancelled'}<span class="text-xs text-amber-400">cancelled</span>{/if}
				{#if run.status === 'error'}<span class="text-xs text-red-400">failed</span>{/if}
			</div>
		{/if}
	</div>
	{#if run?.status === 'error' && run.error}<pre class="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-red-500/10 p-2 text-xs text-red-300">{run.error}</pre>{/if}
	<p class={hint}>Runs play the content saved on disk: unsaved editor changes are not included.</p>
</div>
