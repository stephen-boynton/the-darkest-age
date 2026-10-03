import { Worker } from 'node:worker_threads';
import { gamesInRequest, mergeBalanceReports, type BalanceReport, type BalanceRequest } from '../sim/index.js';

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

/** Seed chunks per worker: more chunks than workers gives finer progress and evens out slow chunks. */
const CHUNKS_PER_WORKER = 8;

/**
 * Runs a balance request on shipped content across `workers` worker threads and merges the partial reports. The seeds
 * are split into adjacent chunks, more than there are workers, which a pool of workers plays in turn; `onProgress`
 * hears the games played so far after each chunk. Merging is exact, so the result equals a single-threaded run.
 */
export async function runBalanceInWorkers(request: BalanceRequest, workers: number, onProgress?: (doneGames: number, totalGames: number) => void): Promise<BalanceReport> {
  const chunks = splitSeeds(request.seeds, workers * CHUNKS_PER_WORKER);
  const totalGames = gamesInRequest(request);
  const partials: BalanceReport[] = [];
  let next = 0, doneGames = 0;
  const pool = Array.from({ length: Math.min(workers, chunks.length) }, () => startWorker());
  try {
    await Promise.all(pool.map(async worker => {
      while (next < chunks.length) {
        const seeds = chunks[next++]!;
        partials.push(await worker.run({ ...request, seeds }));
        doneGames += gamesInRequest({ ...request, seeds });
        onProgress?.(doneGames, totalGames);
      }
    }));
  } finally {
    await Promise.all(pool.map(worker => worker.stop()));
  }
  return mergeBalanceReports(partials);
}

interface PoolWorker { run(request: BalanceRequest): Promise<BalanceReport>; stop(): Promise<number> }

function startWorker(): PoolWorker {
  // The worker module is TypeScript: a small bootstrap registers tsx's loader in the worker before importing it.
  const workerUrl = new URL('./balance-worker.ts', import.meta.url).href;
  const bootstrap = `import('tsx/esm/api').then(({ register }) => { register(); return import(${JSON.stringify(workerUrl)}); });`;
  const worker = new Worker(bootstrap, { eval: true });
  return {
    run: request => new Promise((resolve, reject) => {
      const onError = (error: Error) => { worker.off('exit', onExit); reject(error); };
      const onExit = (code: number) => { worker.off('error', onError); reject(new Error(`Balance worker exited with code ${code}`)); };
      worker.once('error', onError);
      worker.once('exit', onExit);
      worker.once('message', (report: BalanceReport) => { worker.off('error', onError); worker.off('exit', onExit); resolve(report); });
      worker.postMessage(request);
    }),
    stop: () => worker.terminate()
  };
}
