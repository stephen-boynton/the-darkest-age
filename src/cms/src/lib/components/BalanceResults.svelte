<script lang="ts">
	// Balance Lab results: one card per matchup of a balance report, side by
	// side when the run played under both profiles. Figures use the Markdown
	// report's own formatters, so the two always read the same.
	import type { BalanceReport, MatchupReport } from '../../../../sim/balance.js';
	import { balanceSummaryMarkdown, fixed, openingLabel, optionalPercent, percent, range } from '../../../../sim/summary.js';

	let { report }: { report: BalanceReport } = $props();

	let showMarkdown = $state(false);
	const markdown = $derived(showMarkdown ? balanceSummaryMarkdown(report) : '');

	type CardSort = 'card' | 'playRate' | 'meanTurn' | 'playedWin';
	let cardSort = $state<CardSort>('playRate');

	/** Team colors (dataviz categorical slots 1–2, dark steps, validated on the CMS surface); draws are neutral. */
	const TEAM_COLORS = ['#3987e5', '#d95926'];
	const DRAW_COLOR = '#6b7280';
	const teamColor = (team: number) => TEAM_COLORS[team] ?? '#9ca3af';

	function teams(matchup: MatchupReport): number[] {
		return Object.keys(matchup.teamWins).map(Number);
	}

	function verdict(matchup: MatchupReport): string {
		if (matchup.games === 0) return 'No games finished';
		for (const team of teams(matchup)) {
			const ci = matchup.winRateCI[team]!;
			if (ci[0] > 0.5) return `Team ${team} favoured (${percent(matchup.teamWins[team]! / matchup.games)}, CI ${range(ci)})`;
		}
		if (teams(matchup).some((team) => matchup.winRateCI[team]![1] >= 0.5)) return 'Within noise of 50%';
		const draws = matchup.draws.wipe + matchup.draws.turnCap;
		return `Neither team wins half its games: ${percent(draws / matchup.games)} draws`;
	}

	function healthIssues(matchup: MatchupReport): number {
		return matchup.health.rejections + matchup.health.stalls + matchup.health.turnCapHits;
	}

	function cardRows(matchup: MatchupReport) {
		const rows = Object.entries(matchup.perCard).map(([cardId, card]) => ({
			cardId,
			...card,
			playRate: card.playRate.action + card.playRate.stage,
			split: card.playRate,
		}));
		const key = (row: (typeof rows)[number]): number | string =>
			cardSort === 'card' ? row.cardId : cardSort === 'playRate' ? row.playRate : cardSort === 'meanTurn' ? (row.meanTurnPlayed ?? -1) : (row.playedWinRate ?? -1);
		return rows.sort((a, b) => {
			const [x, y] = [key(a), key(b)];
			return typeof x === 'string' ? x.localeCompare(y as string) : (y as number) - x;
		});
	}

	function rollRows(matchup: MatchupReport) {
		return Object.entries(matchup.perCardRolls).flatMap(([cardId, byDie]) => Object.entries(byDie).map(([die, rolls]) => ({ cardId, die, ...rolls })));
	}

	const th = 'px-2 py-1 text-left font-medium text-gray-400';
	const td = 'px-2 py-1 tabular-nums';
</script>

{#snippet sortHeader(key: CardSort, text: string)}
	<th class={th} aria-sort={cardSort === key ? (key === 'card' ? 'ascending' : 'descending') : 'none'}>
		<button type="button" class="hover:text-gray-200 {cardSort === key ? 'text-gray-100 underline' : ''}" onclick={() => (cardSort = key)}>{text}</button>
	</th>
{/snippet}

{#snippet tile(label: string, value: string, detail: string = '', warn: boolean = false)}
	<div class="rounded border p-2 {warn ? 'border-amber-500/60 bg-amber-500/10' : 'border-gray-700 bg-gray-800/40'}">
		<div class="text-xs text-gray-400">{warn ? '⚠ ' : ''}{label}</div>
		<div class="text-lg font-semibold tabular-nums">{value}</div>
		{#if detail}<div class="text-xs text-gray-500">{detail}</div>{/if}
	</div>
{/snippet}

{#snippet matchupCard(matchup: MatchupReport)}
	{@const draws = matchup.draws.wipe + matchup.draws.turnCap}
	{@const share = (n: number) => (matchup.games === 0 ? 0 : n / matchup.games)}
	<!-- The HP loss and trait columns show only when some class took HP loss or had a trait fire, as in the Markdown report. -->
	{@const hpLoss = Object.values(matchup.totals.perClass).some((t) => t.hpLoss > 0)}
	{@const traits = Object.values(matchup.totals.perClass).some((t) => t.traitTriggers > 0)}
	<article class="min-w-0 space-y-4 rounded-lg border border-gray-700 bg-gray-900 p-4" data-testid="matchup-card">
		<header>
			<h3 class="font-semibold">{matchup.name}</h3>
			<p class="text-xs text-gray-500">{matchup.games} games · comboScope <code>{matchup.comboScope}</code> · {openingLabel(matchup.opening)}</p>
		</header>

		<!-- Headline: who wins, with draws between the teams. -->
		<section aria-label="Outcomes">
			<div class="flex h-6 gap-[2px] overflow-hidden rounded">
				{#each teams(matchup) as team, i (team)}
					{#if i === 1 && draws > 0}
						<div style="width: {share(draws) * 100}%; background: {DRAW_COLOR}" title="Draws: {draws} ({percent(share(draws))}) — {matchup.draws.wipe} wipe, {matchup.draws.turnCap} turn cap"></div>
					{/if}
					{#if matchup.teamWins[team]! > 0}
						<div style="width: {share(matchup.teamWins[team]!) * 100}%; background: {teamColor(team)}" title="Team {team} wins: {matchup.teamWins[team]} ({percent(share(matchup.teamWins[team]!))})"></div>
					{/if}
				{/each}
			</div>
			<div class="mt-1 flex justify-between text-xs text-gray-300">
				{#each teams(matchup) as team, i (team)}
					{#if i === 1}<span class="text-gray-400"><span class="mr-1 inline-block h-2 w-2 rounded-sm" style="background: {DRAW_COLOR}"></span>Draws {percent(share(draws))}</span>{/if}
					<span><span class="mr-1 inline-block h-2 w-2 rounded-sm" style="background: {teamColor(team)}"></span>Team {team} {percent(share(matchup.teamWins[team]!))}</span>
				{/each}
			</div>

			<!-- Each team's win rate with its 95% CI on a 0–100% axis; the dashed line is 50%. -->
			<div class="mt-3 space-y-1">
				{#each teams(matchup) as team (team)}
					{@const ci = matchup.winRateCI[team]!}
					{@const rate = share(matchup.teamWins[team]!)}
					<div class="flex items-center gap-2 text-xs">
						<span class="w-14 shrink-0 text-gray-400">Team {team}</span>
						<div class="relative h-4 grow" title="Team {team}: {percent(rate)}, 95% CI {range(ci)}">
							<div class="absolute inset-x-0 top-1/2 h-px bg-gray-700"></div>
							<div class="absolute inset-y-0 left-1/2 border-l border-dashed border-gray-500"></div>
							<div class="absolute top-1/2 h-[2px] -translate-y-1/2" style="left: {ci[0] * 100}%; width: {(ci[1] - ci[0]) * 100}%; background: {teamColor(team)}"></div>
							<div class="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-gray-900" style="left: {rate * 100}%; background: {teamColor(team)}"></div>
						</div>
						<span class="w-32 shrink-0 text-right tabular-nums text-gray-300">{percent(rate)} <span class="text-gray-500">({range(ci)})</span></span>
					</div>
				{/each}
				<div class="flex gap-2 text-[10px] text-gray-500"><span class="w-14 shrink-0"></span><div class="flex grow justify-between"><span>0%</span><span>50%</span><span>100%</span></div><span class="w-32 shrink-0"></span></div>
			</div>
			<p class="mt-2 text-sm font-medium" data-testid="verdict">{verdict(matchup)}</p>
		</section>

		<section class="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Stats">
			{@render tile('Games', String(matchup.games), `${matchup.draws.wipe} wipe · ${matchup.draws.turnCap} turn-cap draws`)}
			{@render tile('Rounds', `${fixed(matchup.rounds.mean, 1)} ± ${fixed(matchup.rounds.sd, 1)}`, 'mean ± sd')}
			{@render tile('First mover wins', optionalPercent(matchup.firstMoverWinRate), 'of decisive games')}
			{@render tile('AI health', String(healthIssues(matchup)), `${matchup.health.rejections} rejections · ${matchup.health.stalls} stalls · ${matchup.health.turnCapHits} turn-cap hits`, healthIssues(matchup) > 0)}
			{@render tile('Waste / turn', `${fixed(matchup.waste.energyUnspentPerTurn)} energy`, `${fixed(matchup.waste.cardsDiscardedPerTurn)} cards discarded unplayed`)}
			{@render tile('Combos', `${matchup.combo.combosFired} combos`, `${matchup.combo.selfCombos} self · ${matchup.combo.staged} staged · ${matchup.combo.expired} expired · ${matchup.combo.fizzled} fizzled`)}
		</section>

		<section aria-label="Per class">
			<h4 class="mb-1 text-sm font-semibold">Per class <span class="font-normal text-gray-500">(per round)</span></h4>
			<div class="overflow-x-auto">
				<table class="w-full text-xs">
					<thead><tr>
						<th class={th}>Class</th><th class={th}>Damage dealt</th><th class={th}>Block absorbed</th><th class={th} title="Counted against the class that took it">Poison taken</th>
						{#if hpLoss}<th class={th}>HP loss taken</th>{/if}
						{#if traits}<th class={th}>Trait triggers</th><th class={th}>Trait amount</th>{/if}
					</tr></thead>
					<tbody>
						{#each Object.entries(matchup.perClass) as [classId, perClass] (classId)}
							<tr class="border-t border-gray-800">
								<td class="px-2 py-1">{classId}</td>
								<td class={td}>{fixed(perClass.damagePerRound)}</td>
								<td class={td}>{fixed(perClass.blockAbsorbedPerRound)}</td>
								<td class={td}>{fixed(perClass.poisonPerRound)}</td>
								{#if hpLoss}<td class={td}>{fixed(perClass.hpLossPerRound)}</td>{/if}
								{#if traits}<td class={td}>{matchup.totals.perClass[classId]!.traitTriggers}</td><td class={td}>{fixed(perClass.traitAmountPerRound)}</td>{/if}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>

		<section aria-label="Per card">
			<h4 class="mb-1 text-sm font-semibold">Per card</h4>
			<div class="overflow-x-auto">
				<table class="w-full text-xs">
					<thead><tr>
						{@render sortHeader('card', 'Card')}
						{@render sortHeader('playRate', 'Plays / draw')}
						{@render sortHeader('meanTurn', 'Mean round')}
						{@render sortHeader('playedWin', 'Played-win rate*')}
					</tr></thead>
					<tbody>
						{#each cardRows(matchup) as row (row.cardId)}
							<tr class="border-t border-gray-800">
								<td class="px-2 py-1">{row.cardId}</td>
								<td class={td} title="{fixed(row.split.action)} as action, {fixed(row.split.stage)} staged">
									<div class="flex items-center gap-2">
										<div class="h-1.5 w-16 shrink-0 rounded-sm bg-gray-800"><div class="h-full rounded-sm bg-gray-400" style="width: {Math.min(row.playRate, 1) * 100}%"></div></div>
										{fixed(row.playRate)}
									</div>
								</td>
								<td class={td}>{fixed(row.meanTurnPlayed, 1)}</td>
								<td class={td}>{optionalPercent(row.playedWinRate)}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<p class="mt-1 text-xs text-gray-500">* Correlational only: cards are played more in long games and by the side already ahead. Compare decks that differ by one card on the same seeds to measure a card.</p>
		</section>

		{#if rollRows(matchup).length > 0}
			<section aria-label="Rolls">
				<h4 class="mb-1 text-sm font-semibold">Rolls</h4>
				<div class="overflow-x-auto">
					<table class="w-full text-xs">
						<thead><tr>
							<th class={th}>Card</th><th class={th}>Die</th><th class={th}>Rolls</th><th class={th}>Hit rate</th><th class={th}>Stated</th><th class={th}>95% CI</th>
							<th class={th} title="Correlational, per roll">Win after hit</th><th class={th} title="Correlational, per roll">Win after miss</th>
						</tr></thead>
						<tbody>
							{#each rollRows(matchup) as row (`${row.cardId}:${row.die}`)}
								{@const outside = row.statedHitRate < row.hitRateCI[0] || row.statedHitRate > row.hitRateCI[1]}
								<tr class="border-t border-gray-800">
									<td class="px-2 py-1">{row.cardId}</td>
									<td class={td}>{row.die.replace('/', ', ')}</td>
									<td class={td}>{row.rolls}</td>
									<td class={td}>{percent(row.hitRate)}</td>
									<td class="{td} {outside ? 'text-amber-400' : ''}" title={outside ? 'Stated odds fall outside the 95% CI' : ''}>{percent(row.statedHitRate)}</td>
									<td class={td}>{range(row.hitRateCI)}</td>
									<td class={td}>{optionalPercent(row.winRateAfterHit)}</td>
									<td class={td}>{optionalPercent(row.winRateAfterMiss)}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</section>
		{/if}
	</article>
{/snippet}

<div class="space-y-3">
	<div class="flex items-center gap-3">
		<p class="text-xs text-gray-500">
			Seeds {report.request.seeds.from}–{report.request.seeds.from + report.request.seeds.count - 1} ({report.request.seeds.count}), each played twice with the teams' seats swapped; turn cap {report.request.turnCap}.
		</p>
		<button type="button" class="ml-auto shrink-0 text-xs text-gray-400 underline hover:text-gray-200" onclick={() => (showMarkdown = !showMarkdown)}>{showMarkdown ? 'Hide Markdown' : 'Show Markdown'}</button>
	</div>
	{#if showMarkdown}
		<textarea class="h-72 w-full rounded border border-gray-700 bg-gray-900 p-2 font-mono text-xs" readonly aria-label="Markdown summary">{markdown}</textarea>
	{/if}
	<div class="grid gap-4 {report.matchups.length > 1 ? 'xl:grid-cols-2' : ''}">
		{#each report.matchups as matchup (matchup.name)}
			{@render matchupCard(matchup)}
		{/each}
	</div>
</div>
