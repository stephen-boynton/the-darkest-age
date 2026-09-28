// `npm run balance -- <preset | request.json> [--seeds N] [--from N] [--workers N] [--out DIR]`
// Runs a balance run on shipped content across worker threads and writes a JSON report plus a Markdown summary.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { basename, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { BALANCE_PRESETS, balanceSummaryMarkdown, type BalanceRequest } from '../sim/index.js';
import { runBalanceInWorkers } from './balance-runner.js';

const USAGE = `Usage: npm run balance -- <preset | request.json> [--seeds N] [--from N] [--workers N] [--out DIR]
Presets: ${Object.keys(BALANCE_PRESETS).join(', ')}`;

function parseArgs(argv: readonly string[]): { source: string; options: Map<string, string> } {
  const options = new Map<string, string>();
  let source: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith('--')) {
      const value = argv[++i];
      if (value === undefined) throw new Error(`${arg} needs a value`);
      options.set(arg.slice(2), value);
    } else if (source === undefined) source = arg;
    else throw new Error(`Unexpected argument: ${arg}`);
  }
  if (source === undefined) throw new Error('Name a preset or a request file');
  return { source, options };
}

function positiveInteger(options: Map<string, string>, name: string, fallback: number, minimum = 1): number {
  const raw = options.get(name);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < minimum) throw new Error(`--${name} must be an integer of at least ${minimum}: ${raw}`);
  return value;
}

function loadRequest(source: string): { name: string; request: BalanceRequest } {
  const preset = BALANCE_PRESETS[source];
  if (preset) return { name: source, request: structuredClone(preset) };
  if (!source.endsWith('.json')) throw new Error(`Unknown preset: ${source}`);
  return { name: basename(source, '.json'), request: JSON.parse(readFileSync(source, 'utf8')) as BalanceRequest };
}

async function main(): Promise<void> {
  const { source, options } = parseArgs(process.argv.slice(2));
  const { name, request } = loadRequest(source);
  request.seeds = {
    from: positiveInteger(options, 'from', request.seeds.from, 0),
    count: positiveInteger(options, 'seeds', request.seeds.count)
  };
  const workers = positiveInteger(options, 'workers', availableParallelism());
  const outDir = options.get('out') ?? 'balance-reports';
  const started = performance.now();
  const report = await runBalanceInWorkers(request, workers);
  mkdirSync(outDir, { recursive: true });
  const jsonPath = join(outDir, `${name}.json`);
  const markdownPath = join(outDir, `${name}.md`);
  writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(markdownPath, balanceSummaryMarkdown(report));
  const games = report.matchups.reduce((sum, matchup) => sum + matchup.games, 0);
  console.log(`${games} games on ${workers} workers in ${((performance.now() - started) / 1000).toFixed(1)} s`);
  console.log(`Wrote ${jsonPath} and ${markdownPath}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  console.error(USAGE);
  process.exitCode = 1;
});
