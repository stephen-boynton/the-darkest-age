// @vitest-environment node
// Balance report store: listing and reading the balance-reports directory.
// All tests run against OS temp directories, never the real balance-reports/.
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BalanceReport } from '../../../sim/balance';
import { listBalanceReports, readBalanceReport, runReportName } from './balance-store';

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'balance-store-'));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

/** A report reduced to what listing reads: names and game counts. */
function report(names: string[], games: number): BalanceReport {
	return {
		request: { matchups: names.map((name) => ({ name, seats: [] })), seeds: { from: 0, count: games / 2 }, turnCap: 60 },
		matchups: names.map((name) => ({ name, games })),
	} as unknown as BalanceReport;
}

/** Writes a report pair, the JSON last modified at `modified` (epoch seconds). */
function write(name: string, doc: unknown, modified = 1767225600) {
	const file = join(dir, `${name}.json`);
	writeFileSync(file, JSON.stringify(doc));
	writeFileSync(join(dir, `${name}.md`), '# Balance run\n');
	utimesSync(file, modified, modified);
}

describe('listBalanceReports', () => {
	it('lists every JSON report, newest first, with its matchups and total games', () => {
		write('old', report(['mirror (rules)', 'mirror (planner)'], 40), 1767225600); // 2026-01-01T00:00:00Z
		write('new', report(['coop'], 10), 1769904000); // 2026-02-01T00:00:00Z
		expect(listBalanceReports(dir)).toEqual([
			{ name: 'new', mtime: '2026-02-01T00:00:00.000Z', matchupNames: ['coop'], games: 10 },
			{ name: 'old', mtime: '2026-01-01T00:00:00.000Z', matchupNames: ['mirror (rules)', 'mirror (planner)'], games: 80 },
		]);
	});

	it('skips files that are not reports, and reads a missing directory as empty', () => {
		write('broken', { not: 'a report' });
		writeFileSync(join(dir, 'garbled.json'), '{');
		expect(listBalanceReports(dir)).toEqual([]);
		expect(listBalanceReports(join(dir, 'none'))).toEqual([]);
	});
});

describe('readBalanceReport', () => {
	it('reads a report by name', () => {
		const doc = report(['coop'], 10);
		write('coop-1', doc);
		expect(readBalanceReport(dir, 'coop-1')).toEqual({ status: 'ok', report: doc });
	});

	it('rejects names that could leave the directory, and reports missing ones', () => {
		expect(readBalanceReport(dir, '../secrets').status).toBe('error');
		expect(readBalanceReport(dir, 'a/b').status).toBe('error');
		expect(readBalanceReport(dir, 'absent').status).toBe('missing');
	});
});

describe('runReportName', () => {
	it('slugs the matchup name and stamps it with the run time, so runs never overwrite each other', () => {
		expect(runReportName('Coop 2v3: Warden + Pyro', '2026-10-03T08:24:05.123Z')).toBe('coop_2v3_warden_pyro-20261003-082405');
		expect(runReportName('!!!', '2026-10-03T08:24:05.000Z')).toBe('balance-20261003-082405');
	});
});
