// `npm run balance -- <preset | request.json | --stdin> [--seeds N] [--from N] [--workers N] [--out DIR] [--name NAME] [--json-progress]`
// Runs a balance run on shipped content across worker threads and writes a JSON report plus a Markdown summary.
// `--stdin` reads the request JSON from stdin; `--json-progress` speaks NDJSON on stdout for a calling program (the CMS):
// `{"type":"progress","done","total"}` lines, then `{"type":"done","jsonPath","markdownPath"}` or `{"type":"error","message"}`.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { basename, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { BALANCE_PRESETS, balanceSummaryMarkdown, type BalanceRequest } from '../sim/index.js';
import { runBalanceInWorkers } from './balance-runner.js';

const USAGE = `Usage: npm run balance -- <preset | request.json | --stdin> [--seeds N] [--from N] [--workers N] [--out DIR] [--name NAME] [--json-progress]
Presets: ${Object.keys(BALANCE_PRESETS).join(', ')}`;

/** Flags that take no value. */
const FLAGS = new Set(['stdin', 'json-progress']);

function parseArgs(argv: readonly string[]): { source: string | undefined; options: Map<string, string>; flags: Set<string> } {
  const options = new Map<string, string>();
  const flags = new Set<string>();
  let source: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith('--') && FLAGS.has(arg.slice(2))) flags.add(arg.slice(2));
    else if (arg.startsWith('--')) {
      const value = argv[++i];
      if (value === undefined) throw new Error(`${arg} needs a value`);
      options.set(arg.slice(2), value);
    } else if (source === undefined) source = arg;
    else throw new Error(`Unexpected argument: ${arg}`);
  }
  if ((source === undefined) === !flags.has('stdin')) throw new Error('Name a preset or a request file, or pass --stdin');
  return { source, options, flags };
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

function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => { text += chunk; });
    process.stdin.on('end', () => resolve(text));
    process.stdin.on('error', reject);
  });
}

/** A report name becomes a file name: nothing that could leave the output directory. */
function reportName(raw: string): string {
  if (!/^[\w.-]+$/.test(raw) || raw.includes('..')) throw new Error(`--name must be letters, digits, '_', '-' or '.': ${raw}`);
  return raw;
}

/** One NDJSON line for a calling program. */
function emit(message: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

const jsonProgress = process.argv.includes('--json-progress');

async function main(): Promise<void> {
  const { source, options, flags } = parseArgs(process.argv.slice(2));
  const loaded = source === undefined
    ? { name: 'stdin', request: JSON.parse(await readStdin()) as BalanceRequest }
    : loadRequest(source);
  const request = loaded.request;
  const name = options.has('name') ? reportName(options.get('name')!) : loaded.name;
  request.seeds = {
    from: positiveInteger(options, 'from', request.seeds.from, 0),
    count: positiveInteger(options, 'seeds', request.seeds.count)
  };
  const workers = positiveInteger(options, 'workers', availableParallelism());
  const outDir = options.get('out') ?? 'balance-reports';
  const started = performance.now();
  const report = await runBalanceInWorkers(request, workers, flags.has('json-progress') ? (done, total) => emit({ type: 'progress', done, total }) : undefined);
  mkdirSync(outDir, { recursive: true });
  const jsonPath = join(outDir, `${name}.json`);
  const markdownPath = join(outDir, `${name}.md`);
  // Written aside and renamed into place, so a run killed mid-write (a CMS cancel) never leaves a truncated report.
  writeFileSync(`${jsonPath}.tmp`, `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(`${markdownPath}.tmp`, balanceSummaryMarkdown(report));
  renameSync(`${markdownPath}.tmp`, markdownPath);
  renameSync(`${jsonPath}.tmp`, jsonPath);
  if (flags.has('json-progress')) { emit({ type: 'done', jsonPath, markdownPath }); return; }
  const games = report.matchups.reduce((sum, matchup) => sum + matchup.games, 0);
  console.log(`${games} games on ${workers} workers in ${((performance.now() - started) / 1000).toFixed(1)} s`);
  console.log(`Wrote ${jsonPath} and ${markdownPath}`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  if (jsonProgress) emit({ type: 'error', message });
  else {
    console.error(message);
    console.error(USAGE);
  }
  process.exitCode = 1;
});
