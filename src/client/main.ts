/**
 * Client bootstrap (presentation only). BattleClient (ticket 04) owns the
 * WebSocket connection, reconnect identity, and intent loop; this module only
 * renders server-provided views into the hand panel and turns user input into
 * intents. The canvas stays the battle surface; the animator (ticket 05) will
 * drive presentation locking.
 */
import { createHandElement } from './card-view.js';
import { readClientConfig, BattleClient, type BattleClientState } from './battle-client.js';
import { loadContentCatalog } from '../content/catalog.js';

const canvas = document.querySelector('canvas') ?? document.body.appendChild(document.createElement('canvas'));
const context = canvas.getContext('2d');
function frame(): void {
  const ratio = window.devicePixelRatio || 1; canvas.width = innerWidth * ratio; canvas.height = innerHeight * ratio;
  canvas.style.width = `${innerWidth}px`; canvas.style.height = `${innerHeight}px`;
  context?.clearRect(0, 0, canvas.width, canvas.height); requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Hand panel: rebuilt from each server view commit; cards render authored art
// or the defined card-back fallback (src/client/card-art.ts / card-view.ts).
const handRegion = document.createElement('section');
handRegion.id = 'hand-panel';
const handList = createHandElement(document, []);
handRegion.append(handList);

// Status line: connection/lifecycle state surfaced for the player.
const statusLine = document.createElement('p');
statusLine.id = 'connection-status';

// End-turn control: the only non-card intent a seat can submit.
const endTurnButton = document.createElement('button');
endTurnButton.id = 'end-turn';
endTurnButton.textContent = 'End Turn';
endTurnButton.disabled = true;

document.body.append(statusLine, endTurnButton, handRegion);

const config = readClientConfig(window.location.search);
const client = new BattleClient({
  config,
  storage: window.localStorage,
  clock: { schedule: (fn, delayMs) => window.setTimeout(fn, delayMs) },
  socketFactory: url => {
    // The adapter forwards every handler property to the real WebSocket, so
    // BattleClient's handlers fire in the browser, not just in tests.
    const socket = new WebSocket(url);
    return {
      send: data => socket.send(data),
      close: () => socket.close(),
      get onopen() { return socket.onopen as ((ev?: unknown) => void) | null; },
      set onopen(handler) { socket.onopen = handler as (ev: unknown) => void; },
      get onmessage() { return socket.onmessage as ((ev: { data: string }) => void) | null; },
      set onmessage(handler) { socket.onmessage = handler as (ev: unknown) => void; },
      get onclose() { return socket.onclose as ((ev?: unknown) => void) | null; },
      set onclose(handler) { socket.onclose = handler as (ev: unknown) => void; }
    };
  },
  onStateChange: state => render(state)
});

// Content is shared server+client code: card names for rendering only.
const cardNames = new Map(loadContentCatalog().cards.map(card => [card.id, card.name]));

client.connect();

/**
 * Renders one client-state commit. The view arrives ready-made from the
 * server: this is pure projection, never battle computation.
 */
function render(state: BattleClientState): void {
  statusLine.textContent = describe(state);
  endTurnButton.disabled = state.status !== 'active' || state.view.activeIndex !== state.seat;
  const own = state.status === 'active' ? state.view.combatants[state.seat] : undefined;
  const handIds: string[] = own && 'hand' in own && Array.isArray(own.hand) ? own.hand : [];
  handRegion.replaceChildren(createHandElement(document, handIds.map(id => ({ card: { id, name: cardNames.get(id) ?? id } }))));
}

function describe(state: BattleClientState): string {
  switch (state.status) {
    case 'connecting': return 'Connecting…';
    case 'joined': return `Seated as combatant ${state.seat}`;
    case 'waiting': return `Waiting for players (${state.seats.filled}/${state.seats.needed})`;
    case 'active': return state.view.winnerTeam !== null ? 'Battle over' : `Turn ${state.view.turnNumber}`;
    case 'error': return `Error: ${state.message}`;
  }
}

endTurnButton.addEventListener('click', () => { client.submitIntent({ kind: 'END_TURN' }); });
