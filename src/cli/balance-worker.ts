import { parentPort, workerData } from 'node:worker_threads';
import { loadContentCatalog } from '../content/catalog.js';
import { runBalance, type BalanceRequest } from '../sim/index.js';

// One seed chunk of a balance run, on shipped content.
parentPort!.postMessage(runBalance(workerData as BalanceRequest, { catalog: loadContentCatalog() }));
