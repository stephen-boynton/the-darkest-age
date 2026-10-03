// Balance Lab server logic: the balance-reports directory and the one balance
// run in flight. A run is a child process of the balance CLI (ADR 0012), so it
// always plays the content saved on disk and never blocks the dev server.
// File-backed functions take the directory so tests use temp dirs;
// vite.config.ts only wires them into middleware.
import { spawn, type ChildProcess } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gamesInRequest, type BalanceReport, type BalanceRequest } from '../../../sim/balance.js';
import { isValidId } from './api.js';
import { slugify } from './slug.js';

export interface BalanceReportSummary {
	/** The file name without `.json`: what `readBalanceReport` takes. */
	name: string;
	/** ISO time the report was last written. */
	mtime: string;
	matchupNames: string[];
	/** Games over all its matchups. */
	games: number;
}

/** Every report in `dir` (CLI- or CMS-made), newest first; files that are not reports are skipped. */
export function listBalanceReports(dir: string): BalanceReportSummary[] {
	let files: string[];
	try {
		files = readdirSync(dir).filter((file) => file.endsWith('.json'));
	} catch {
		return [];
	}
	const summaries: Array<{ summary: BalanceReportSummary; modified: number }> = [];
	for (const file of files) {
		const path = join(dir, file);
		try {
			const report = JSON.parse(readFileSync(path, 'utf8')) as Partial<BalanceReport>;
			if (!Array.isArray(report.matchups)) continue;
			const { mtime, mtimeMs } = statSync(path);
			summaries.push({
				summary: {
					name: file.slice(0, -'.json'.length),
					mtime: mtime.toISOString(),
					matchupNames: report.matchups.map((matchup) => matchup.name),
					games: report.matchups.reduce((sum, matchup) => sum + matchup.games, 0),
				},
				modified: mtimeMs,
			});
		} catch {
			continue;
		}
	}
	return summaries.sort((a, b) => b.modified - a.modified).map(({ summary }) => summary);
}

export type ReadReportResult =
	| { status: 'ok'; report: BalanceReport }
	| { status: 'missing' }
	| { status: 'error'; error: string };

export function readBalanceReport(dir: string, name: string): ReadReportResult {
	if (!isValidId(name)) return { status: 'error', error: `Invalid report name: ${name}` };
	let text: string;
	try {
		text = readFileSync(join(dir, `${name}.json`), 'utf8');
	} catch {
		return { status: 'missing' };
	}
	try {
		return { status: 'ok', report: JSON.parse(text) as BalanceReport };
	} catch (e) {
		return { status: 'error', error: (e as Error).message };
	}
}

/** The report file name for a run started at `isoTime` (UTC): the matchup name's slug plus a timestamp. */
export function runReportName(matchupName: string, isoTime: string): string {
	const stamp = isoTime.replace(/\.\d+Z$/, '').replace(/[-:]/g, '').replace('T', '-');
	return `${slugify(matchupName) || 'balance'}-${stamp}`;
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

export interface RunState {
	status: 'running' | 'done' | 'error' | 'cancelled';
	/** Games played so far, and in all. */
	done: number;
	total: number;
	/** Set once done: the report to read back. */
	reportName?: string;
	error?: string;
}

/** The balance CLI invocation for a run: `--stdin --json-progress --name <reportName>`. */
export type BalanceCommand = (reportName: string) => { command: string; args: string[]; cwd: string };

/** The CLI on the repo's own tsx: a fresh process reads the content saved on disk. */
export function balanceCliCommand(repoRoot: string): BalanceCommand {
	return (reportName) => ({
		command: join(repoRoot, 'node_modules', '.bin', 'tsx'),
		args: ['src/cli/balance.ts', '--stdin', '--json-progress', '--name', reportName],
		cwd: repoRoot,
	});
}

/** The balance runs this server started, one at a time: the runner already uses every core. */
export class BalanceRuns {
	private readonly runs = new Map<string, RunState>();
	private current: { id: string; child: ChildProcess } | undefined;
	private nextId = 1;
	private readonly command: BalanceCommand;

	constructor(command: BalanceCommand) {
		this.command = command;
	}

	start(request: BalanceRequest, reportName: string): { status: 'started'; runId: string } | { status: 'busy' } {
		if (this.current) return { status: 'busy' };
		const id = String(this.nextId++);
		const state: RunState = { status: 'running', done: 0, total: gamesInRequest(request) };
		this.runs.set(id, state);
		const { command, args, cwd } = this.command(reportName);
		const child = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
		this.current = { id, child };
		let stdout = '', stderr = '';
		child.stdout!.setEncoding('utf8').on('data', (chunk: string) => {
			stdout += chunk;
			const lines = stdout.split('\n');
			stdout = lines.pop()!;
			for (const line of lines) if (line.trim()) applyMessage(state, line, reportName);
		});
		child.stderr!.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk; });
		const finish = (error?: string) => {
			if (this.current?.id === id) this.current = undefined;
			if (state.status !== 'running') return;
			state.status = 'error';
			state.error = error ?? (stderr.trim() || 'The balance run stopped without a report');
		};
		child.on('error', (e) => finish(e.message));
		child.on('close', () => finish());
		child.stdin!.end(JSON.stringify(request));
		return { status: 'started', runId: id };
	}

	get(id: string): RunState | undefined {
		return this.runs.get(id);
	}

	/** Kills the run's process; it writes its report only at the end, so nothing is saved. */
	cancel(id: string): RunState | undefined {
		const state = this.runs.get(id);
		if (state?.status === 'running' && this.current?.id === id) {
			state.status = 'cancelled';
			this.current.child.kill();
		}
		return state;
	}

	/** Kills any run in flight: the dev server is shutting down. */
	dispose(): void {
		if (this.current) this.cancel(this.current.id);
	}
}

/** Folds one NDJSON line from the CLI's `--json-progress` output into the run's state. */
function applyMessage(state: RunState, line: string, reportName: string): void {
	let message: { type?: string; done?: number; total?: number; message?: string };
	try {
		message = JSON.parse(line);
	} catch {
		return;
	}
	if (state.status !== 'running') return;
	if (message.type === 'progress') {
		state.done = message.done ?? state.done;
		state.total = message.total ?? state.total;
	} else if (message.type === 'done') {
		state.status = 'done';
		state.done = state.total;
		state.reportName = reportName;
	} else if (message.type === 'error') {
		state.status = 'error';
		state.error = message.message ?? 'The balance run failed';
	}
}
