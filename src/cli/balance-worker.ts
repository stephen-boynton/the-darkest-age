import { parentPort, workerData } from 'node:worker_threads';
import { loadContentCatalog } from '../content/catalog.js';
import { settings } from '../content/data/settings.js';
import { rulesConfigFor } from '../content/settings.js';
import { runBalance, type BalanceRequest } from '../sim/index.js';

// One seed chunk of a balance run, on shipped content and the game's settings.
parentPort!.postMessage(runBalance(workerData as BalanceRequest, { catalog: loadContentCatalog(), rules: rulesConfigFor(settings) }));
