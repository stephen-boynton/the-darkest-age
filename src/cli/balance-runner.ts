import { Worker } from 'node:worker_threads';
import { mergeBalanceReports, type BalanceReport, type BalanceRequest } from '../sim/index.js';

/** Splits a seed range into up to `parts` adjacent, non-empty chunks in seed order. */
export function splitSeeds(seeds: BalanceRequest['seeds'], parts: number): Array<BalanceRequest['seeds']> {
  const count = Math.max(1, Math.min(parts, seeds.count));
  const chunks: Array<BalanceRequest['seeds']> = [];
  let from = seeds.from;
  for (let index = 0; index < count; index++) {
    const size = Math.floor(seeds.count / count) + (index < seeds.count % count ? 1 : 0);
    chunks.push({ from, count: size });
    from += size;
  }
  return chunks;
}

/**
 * Runs a balance request on shipped content across `workers` worker threads, one adjacent seed chunk each,
 * and merges the partial reports. Merging is exact, so the result equals a single-threaded run.
 */
export async function runBalanceInWorkers(request: BalanceRequest, workers: number): Promise<BalanceReport> {
  const partials = await Promise.all(splitSeeds(request.seeds, workers).map(seeds => runInWorker({ ...request, seeds })));
  return mergeBalanceReports(partials);
}

function runInWorker(request: BalanceRequest): Promise<BalanceReport> {
  return new Promise((resolve, reject) => {
    // The worker module is TypeScript: a small bootstrap registers tsx's loader in the worker before importing it.
    const workerUrl = new URL('./balance-worker.ts', import.meta.url).href;
    const bootstrap = `import('tsx/esm/api').then(({ register }) => { register(); return import(${JSON.stringify(workerUrl)}); });`;
    const worker = new Worker(bootstrap, { eval: true, workerData: request });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', code => { if (code !== 0) reject(new Error(`Balance worker exited with code ${code}`)); });
  });
}
