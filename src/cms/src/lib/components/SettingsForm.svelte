<script lang="ts">
	// Settings form: the player-experience tunables, grouped. Numbers are typed
	// as text and never clamped; the draft validator reports what's wrong.
	import { DIE_SIDES } from '../../../../rules/roll.js';
	import { DEFAULT_SETTINGS, SCORING_WEIGHT_KEYS, SETTING_RANGES } from '../../../../content/settings.js';
	import type { ScoringWeights } from '../../../../rules/ai-profiles.js';
	import { settingsToDraft, type ScalarSettingField, type SettingsDraft } from '../settings-draft';
	import type { FieldError } from '../types';

	let { draft = $bindable(), errors = [] }: { draft: SettingsDraft; errors?: FieldError[] } = $props();

	const errorsFor = (field: string) => errors.filter((e) => e.field === field).map((e) => e.message);
	const defaults = settingsToDraft(DEFAULT_SETTINGS);

	/** What each weight scores, from the planner's own documentation in rules/ai-profiles.ts. */
	const WEIGHT_HELP: Record<keyof ScoringWeights, string> = {
		enemyHpLost: 'per point of HP the enemy team lost this turn',
		enemiesKilled: 'per enemy killed this turn',
		ownHp: "per point of HP the planner's team holds",
		alliesLost: 'per ally dead, or expected dead once the enemies act',
		blockStanding: 'per point of block still standing when the enemies act',
		statusValue: "per point of statuses' expected remaining value",
		stagedSynergy: "discount on the planner's staged combo slot",
		unspentEnergy: 'penalty per energy left unspent while a play was affordable'
	};

	const input = 'w-32 rounded border border-gray-700 bg-gray-900 px-3 py-1.5 text-sm';
	const label = 'block text-sm';
	const hint = 'text-xs text-gray-500';
</script>

{#snippet fieldErrors(field: string)}
	{#each errorsFor(field) as message}<p class="mt-0.5 text-xs text-red-400" data-error-field={field}>{message}</p>{/each}
{/snippet}

{#snippet scalar(field: ScalarSettingField, text: string, help: string, unit: string)}
	<div class="flex flex-wrap items-start gap-x-4 gap-y-1">
		<div class="w-64">
			<label class={label} for="setting-{field}">{text}</label>
			<p class={hint}>{help}</p>
		</div>
		<div>
			<div class="flex items-center gap-2">
				<input id="setting-{field}" class={input} inputmode="numeric" bind:value={draft[field]} />
				<span class={hint}>{unit}</span>
				{#if draft[field] !== defaults[field]}
					<button type="button" class="text-xs text-gray-400 underline hover:text-gray-200" data-testid="reset-{field}" onclick={() => (draft[field] = defaults[field])}>
						reset to {defaults[field]}
					</button>
				{/if}
			</div>
			{@render fieldErrors(field)}
		</div>
	</div>
{/snippet}

<div class="space-y-6">
	<section class="space-y-4 rounded border border-gray-700 bg-gray-800/40 p-4">
		<h3 class="text-sm font-semibold uppercase tracking-wide text-gray-400">Turn</h3>
		{@render scalar('turnMs', 'Turn length', `How long a player has to act before the turn is ended for them (${SETTING_RANGES.turnMs.min}–${SETTING_RANGES.turnMs.max}).`, 'ms')}
		{@render scalar('initiativeDie', 'Initiative die', `Sides of the die each combatant rolls for turn order. One of ${DIE_SIDES.join(', ')}.`, 'sides')}
	</section>

	<section class="space-y-4 rounded border border-gray-700 bg-gray-800/40 p-4">
		<h3 class="text-sm font-semibold uppercase tracking-wide text-gray-400">Pacing</h3>
		{@render scalar('eventMs', 'Event hold', `How long each battle event stays on screen before the next plays (${SETTING_RANGES.eventMs.min}–${SETTING_RANGES.eventMs.max}). Floor: the stage's feedback animations take up to 500 ms.`, 'ms')}
		{@render scalar('dieRolledMs', 'Die roll hold', 'How long a rolled die stays on screen so it reads before its outcome plays.', 'ms')}
		{@render scalar('aiThinkMs', 'AI think pause', "Extra pause at the start of an AI seat's turn, before its first play. 0 is none.", 'ms')}
	</section>

	<section class="space-y-4 rounded border border-gray-700 bg-gray-800/40 p-4">
		<h3 class="text-sm font-semibold uppercase tracking-wide text-gray-400">Statuses</h3>
		{@render scalar('vulnerablePercentPerStack', 'Vulnerable % per stack', `How much more damage each stack of Vulnerable adds to hits from cards with its tag (${SETTING_RANGES.vulnerablePercentPerStack.min}–${SETTING_RANGES.vulnerablePercentPerStack.max}). Stacks add: 2 stacks at 25 is +50%.`, '%')}
	</section>

	<section class="space-y-4 rounded border border-gray-700 bg-gray-800/40 p-4">
		<h3 class="text-sm font-semibold uppercase tracking-wide text-gray-400">Planner AI</h3>
		{@render scalar('nodeBudget', 'Search budget', 'The most rules resolutions one decision may make. Higher plays better and costs server time.', 'nodes')}
		<div>
			<p class={label}>Scoring weights</p>
			<p class="mb-2 {hint}">How the planner scores the end of a turn, beneath its won / not lost / lost ordering.</p>
			<div class="space-y-2">
				{#each SCORING_WEIGHT_KEYS as key (key)}
					<div class="flex flex-wrap items-center gap-x-4">
						<label class="w-40 font-mono text-xs" for="weight-{key}">{key}</label>
						<input id="weight-{key}" class={input} inputmode="decimal" bind:value={draft.weights[key]} />
						<span class={hint}>{WEIGHT_HELP[key]}</span>
						{#if draft.weights[key] !== defaults.weights[key]}
							<button type="button" class="text-xs text-gray-400 underline hover:text-gray-200" data-testid="reset-weight-{key}" onclick={() => (draft.weights[key] = defaults.weights[key])}>reset to {defaults.weights[key]}</button>
						{/if}
					</div>
					{@render fieldErrors(`weights.${key}`)}
				{/each}
			</div>
		</div>
	</section>
	{@render fieldErrors('settings')}
</div>
