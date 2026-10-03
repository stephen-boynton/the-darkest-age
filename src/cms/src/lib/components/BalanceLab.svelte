<script lang="ts">
	// Balance Lab page: past reports, the run form, and the selected report's
	// results. Runs go through /api/balance (vite.config.ts), which plays them
	// in a child process of the balance CLI and saves them to balance-reports/.
	import { onDestroy, onMount } from 'svelte';
	import type { BalanceReport, BalanceRequest } from '../../../../sim/balance.js';
	import { draftToRequest, emptyBalanceDraft, requestToDraft, validateBalanceDraft, type BalanceDraft } from '../balance-draft';
	import type { BalanceReportSummary, RunState } from '../balance-store';
	import BalanceForm from './BalanceForm.svelte';
	import BalanceResults from './BalanceResults.svelte';

	let {
		classes,
		decks,
	}: {
		classes: Array<{ id: string; name: string; defaultDeck: string }>;
		decks: Array<{ id: string; name: string }>;
	} = $props();

	/** How often the page asks the server for the run's progress. */
	const POLL_MS = 500;

	let presets = $state<Record<string, BalanceRequest>>({});
	let reports = $state<BalanceReportSummary[]>([]);
	let selected = $state<{ name: string; report: BalanceReport } | null>(null);
	let draft = $state<BalanceDraft>(emptyBalanceDraft());
	let run = $state<RunState | null>(null);
	let runId: string | null = null;
	let poll: ReturnType<typeof setInterval> | undefined;
	let status = $state('');

	const errors = $derived(validateBalanceDraft(draft, { classIds: classes.map((c) => c.id), deckIds: decks.map((d) => d.id) }));

	onMount(async () => {
		const res = await fetch('/api/balance/presets');
		if (res.ok) presets = await res.json();
		await loadReports();
	});

	onDestroy(() => clearInterval(poll));

	async function loadReports() {
		const res = await fetch('/api/balance/reports');
		if (res.ok) reports = await res.json();
	}

	async function openReport(name: string): Promise<BalanceReport | null> {
		const res = await fetch(`/api/balance/reports/${encodeURIComponent(name)}`);
		if (!res.ok) {
			status = `Could not open report ${name}`;
			return null;
		}
		const report = (await res.json()) as BalanceReport;
		selected = { name, report };
		status = '';
		return report;
	}

	async function rerun(name: string) {
		const report = await openReport(name);
		if (!report) return;
		draft = requestToDraft(report.request);
		const kept = draftToRequest(draft).matchups.length;
		if (kept < report.request.matchups.length) {
			status = `The form holds one matchup: re-running ${draft.name} only, not the report's other ${report.request.matchups.length - kept}.`;
		}
	}

	async function start() {
		status = '';
		if (errors.length > 0) return;
		const res = await fetch('/api/balance/run', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ request: draftToRequest(draft), name: draft.name }),
		});
		const body = await res.json();
		if (!res.ok) {
			status = body.error ?? res.statusText;
			return;
		}
		runId = body.runId;
		run = { status: 'running', done: 0, total: 0 };
		clearInterval(poll);
		poll = setInterval(() => void refresh(), POLL_MS);
	}

	async function refresh() {
		if (runId === null) return;
		const res = await fetch(`/api/balance/run/${runId}`);
		if (res.status === 404) {
			// The dev server restarted and forgot the run (its process went with it).
			clearInterval(poll);
			run = { ...run!, status: 'error', error: 'The CMS server restarted: the run was lost.' };
			return;
		}
		if (!res.ok) return;
		run = await res.json();
		if (run!.status === 'running') return;
		clearInterval(poll);
		if (run!.status === 'done' && run!.reportName) {
			await loadReports();
			await openReport(run!.reportName);
		}
	}

	async function cancel() {
		if (runId === null) return;
		const res = await fetch(`/api/balance/run/${runId}/cancel`, { method: 'POST' });
		if (res.ok) run = await res.json();
		clearInterval(poll);
	}
</script>

<div class="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
	<aside class="space-y-2">
		<h3 class="text-sm font-semibold">History</h3>
		{#if reports.length === 0}<p class="text-xs text-gray-500">No reports in balance-reports/ yet.</p>{/if}
		<ul class="space-y-1" data-testid="balance-history">
			{#each reports as summary (summary.name)}
				<li class="rounded border p-2 text-xs {selected?.name === summary.name ? 'border-indigo-500 bg-indigo-500/10' : 'border-gray-700 hover:border-gray-500'}">
					<button type="button" class="block w-full text-left" onclick={() => void openReport(summary.name)}>
						<span class="block truncate font-medium text-gray-200" title={summary.matchupNames.join('\n')}>{summary.name}</span>
						<span class="text-gray-500">{new Date(summary.mtime).toLocaleString()} · {summary.games} games</span>
					</button>
					<button type="button" class="mt-1 text-gray-400 underline hover:text-gray-200" onclick={() => void rerun(summary.name)}>Re-run</button>
				</li>
			{/each}
		</ul>
	</aside>

	<div class="min-w-0 space-y-6">
		<BalanceForm bind:draft {errors} {classes} {decks} {presets} {run} onrun={() => void start()} oncancel={() => void cancel()} />
		{#if status}<p class="text-sm text-amber-400">{status}</p>{/if}
		{#if selected}
			<section>
				<h3 class="mb-2 text-sm font-semibold">Results: <span class="font-mono">{selected.name}</span></h3>
				<BalanceResults report={selected.report} />
			</section>
		{/if}
	</div>
</div>
