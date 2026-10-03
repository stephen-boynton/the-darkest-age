import { parentPort } from 'node:worker_threads';
import { loadContentCatalog } from '../content/catalog.js';
import { settings } from '../content/data/settings.js';
import { rulesConfigFor } from '../content/settings.js';
import { runBalance, type BalanceRequest } from '../sim/index.js';

// Plays seed chunks of a balance run on shipped content and the game's settings: one report back per request posted.
const options = { catalog: loadContentCatalog(), rules: rulesConfigFor(settings) };
parentPort!.on('message', (request: BalanceRequest) => parentPort!.postMessage(runBalance(request, options)));
