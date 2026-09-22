/**
 * Client bootstrap (presentation only). BattleClient (ticket 04) owns the
 * WebSocket connection, reconnect identity, and intent loop; the battle
 * screen (ticket 06) renders server-provided authoritative views into the
 * full-window canvas presentation and turns user input into intents. The
 * event-batch animator (ticket 05) drives presentation locking and ordered
 * event playback; committed board state changes only when a batch finishes.
 */
import { readClientConfig, deriveServerUrl, BattleClient, type BattleClientState, type ClientSocket } from './battle-client.js';
import { PlayerSessionClient, type PlayerSessionState } from './player-session-client.js';
import { healthUrlFor, probeGameHealth } from './connection-diagnostics.js';
import { EventBatchAnimator } from './event-batch-animator.js';
import { createBattleScreen } from './battle-screen.js';
import { loadContentCatalog } from '../content/catalog.js';
import type { ValidAction } from '../rules/types.js';

// Full-window canvas at device-pixel-ratio resolution, redrawn every frame.
const canvas = document.querySelector('canvas') ?? document.body.appendChild(document.createElement('canvas'));
const context = canvas.getContext('2d');
function frame(): void {
  const ratio = window.devicePixelRatio || 1; canvas.width = innerWidth * ratio; canvas.height = innerHeight * ratio;
  canvas.style.width = `${innerWidth}px`; canvas.style.height = `${innerHeight}px`;
  context?.clearRect(0, 0, canvas.width, canvas.height);
  if (context) {
    // The canvas surface carries the turn header text (turn number, active
    // combatant, remaining time); panels overlay it as DOM.
    const header = screen.root.querySelector('[data-role="turn-header"]');
    if (header?.textContent) {
      context.fillStyle = '#eee';
      context.font = `bold ${16 * ratio}px sans-serif`;
      context.textAlign = 'center';
      context.fillText(header.textContent, canvas.width / 2, 24 * ratio);
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Status line: connection/lifecycle state surfaced for the player.
const statusLine = document.createElement('p');
statusLine.id = 'connection-status';

// Content is shared server+client code: card names, costs, and effect
// summaries for rendering only.
const cardCatalog = loadContentCatalog();
const cards = new Map(cardCatalog.cards.map(card => [card.id, card]));

// Battle screen (ticket 06): the whole canvas presentation — turn header,
// combatant panels, synergy strip, hand with targeting, end turn, and event
// feedback. Every player intent leaves through the BattleClient.
const screen = createBattleScreen({
  doc: document,
  cards,
  onIntent: intent => { client.submitIntent(intent); }
});
document.body.append(statusLine, screen.root);

// Event-batch animator (ticket 05): authoritative updates containing events
// play their events in order with fixed pacing; the view commits only after
// the final event finishes, and input stays locked while a batch animates.
// Empty updates (e.g. reconnect snapshots) commit immediately with no fake
// animation. The animator is pure presentation: it never mutates battle state.
const EVENT_MS = 600;
let activeState: Extract<BattleClientState, { status: 'active' }> | null = null;
let lastSeenView: unknown = null;
/** Wall-clock deadline for the active human turn, if the server sent one. */
let turnDeadline: number | null = null;

function noteTurnTime(msRemaining: number | null): void {
  turnDeadline = msRemaining === null ? null : performance.now() + msRemaining;
}

// The header's remaining time ticks between authoritative commits.
window.setInterval(() => {
  if (turnDeadline !== null) screen.updateTurnTime(Math.max(0, turnDeadline - performance.now()));
}, 1000);

const animator = new EventBatchAnimator({
  clock: { schedule: (fn, delayMs) => window.setTimeout(fn, delayMs), cancel: id => window.clearTimeout(id) },
  perEventMs: EVENT_MS,
  onEventPlayed: played => screen.showEvent(played),
  onCommit: commit => {
    if (activeState && commit.view === activeState.view) {
      noteTurnTime(activeState.turnMsRemaining);
      screen.commit(activeState.view, activeState.validActions as ValidAction[], activeState.turnMsRemaining, activeState.seat);
    }
  },
  onLockChange: locked => screen.setLocked(locked)
});

// Declared before the module top-level `clientConnect()` call below: the
// assignment inside clientConnect() runs during module evaluation, so this
// binding must already be initialized (temporal-dead-zone regression).
let client!: BattleClient;
/** Last surfaced endpoint diagnostic (ticket 05): stays visible across the
 *  reconnect loop's transient 'connecting' states until recovery or error. */
let lastDiagnostic: string | null = null;

// Player session (ticket 01): establish/resume the server-owned identity
// alongside battle entry. The credential is retained in memory for the
// current client lifetime; an identity failure returns to identity setup.
// The battle join presents that credential so the server binds seats to the
// session (ticket 02).
// One derivation (ticket 04): both the session client and the battle client
// resolve the WebSocket endpoint from the served page origin (or the ?server
// override), never a hardcoded localhost.
const serverUrl = deriveServerUrl(window.location.search, window.location.origin);

const sessionClient = new PlayerSessionClient({
  serverUrl,
  socketFactory: createWebSocketAdapter,
  // Ticket 05: classify transport failures by probing the server's HTTP
  // health endpoint (ticket 02) — server unavailable vs not-the-game vs
  // WebSocket-only — and surface actionable, internals-free messages.
  httpProbe: makeHttpProbe(serverUrl),
  onStateChange: state => renderSession(state)
});
sessionClient.establish();

function renderSession(state: PlayerSessionState): void {
  // Identity state shares the status line only when it needs player action;
  // established sessions continue silently into the battle flow. The
  // recovery hint names the path (ticket 04): identity failures return to
  // identity setup, never touching Room or battle error handling.
  if (state.status === 'identity-error') {
    statusLine.textContent =
      state.recovery === 'establish'
        ? `Identity error (${state.reason}): ${state.message} — establishing a new session`
        : `Identity error (${state.reason}): ${state.message}`;
  }
  // Ticket 05: endpoint failures show the classified, actionable message.
  if (state.status === 'connection-failed') statusLine.textContent = state.message;
}

/** Maps the browser WebSocket onto the ClientSocket surface the clients drive.
 *  Every handler property forwards so client handlers fire in the browser,
 *  not just in tests. Shared by the session and battle clients. */
function createWebSocketAdapter(url: string): ClientSocket {
  const socket = new WebSocket(url);
  return {
    send: data => socket.send(data),
    close: () => socket.close(),
    get onopen() { return socket.onopen as ((ev?: unknown) => void) | null; },
    set onopen(handler) { socket.onopen = handler as (ev: unknown) => void; },
    get onmessage() { return socket.onmessage as ((ev: { data: string }) => void) | null; },
    set onmessage(handler) { socket.onmessage = handler as (ev: { data: string }) => void; },
    get onclose() { return socket.onclose as ((ev?: unknown) => void) | null; },
    set onclose(handler) { socket.onclose = handler as (ev: unknown) => void; }
  };
}

/** Builds the HTTP health probe (ticket 05) for one server endpoint.
 *  The probe result classifies endpoint failures for the connection
 *  diagnostics; it carries no server internals, only reachability. */
function makeHttpProbe(serverUrl: string): () => Promise<{ reachable: boolean; gameHealth: boolean }> {
  const healthUrl = healthUrlFor(serverUrl);
  return () =>
    probeGameHealth(
      async url => {
        const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
        return { status: res.status, body: await res.text() };
      },
      healthUrl
    );
}

clientConnect();

function clientConnect(): void {
  const config = readClientConfig(window.location.search, window.location.origin);
  client = new BattleClient({
    config,
    storage: window.localStorage,
    clock: { schedule: (fn, delayMs) => window.setTimeout(fn, delayMs) },
    socketFactory: createWebSocketAdapter,
    httpProbe: makeHttpProbe(config.serverUrl),
    onStateChange: state => render(state),
    credential: () => sessionClient.currentCredential()
  });
  client.connect();
}

/** Renders one client-state commit. The view arrives ready-made from the
 *  server: this is pure projection, never battle computation. */
function render(state: BattleClientState): void {
  // Ticket 05: once an endpoint diagnostic is showing, keep it visible while
  // the reconnect loop flips through 'connecting' states — the diagnostic
  // clears only when the connection actually succeeds (joined/active) or an
  // application-level error replaces it.
  if (state.status === 'unreachable') lastDiagnostic = state.message;
  if (state.status === 'joined' || state.status === 'error') lastDiagnostic = null;
  statusLine.textContent = lastDiagnostic && state.status === 'connecting' ? lastDiagnostic : describe(state);
  if (state.status !== 'active') {
    activeState = null;
    if (state.status === 'error' || state.status === 'connecting') animator.reset();
    return;
  }
  activeState = state;
  if (state.view !== lastSeenView) {
    // Fresh authoritative update: feed it to the animator. Rejection
    // re-renders reuse the same view reference and skip playback.
    lastSeenView = state.view;
    animator.applyUpdate({
      events: state.events,
      view: state.view,
      validActions: state.validActions,
      ackSeq: state.ackSeq,
      turnMsRemaining: state.turnMsRemaining
    });
  } else {
    noteTurnTime(state.turnMsRemaining);
    screen.commit(state.view, state.validActions as ValidAction[], state.turnMsRemaining, state.seat);
  }
}

function describe(state: BattleClientState): string {
  switch (state.status) {
    case 'connecting': return 'Connecting…';
    case 'joined': return `Seated as combatant ${state.seat}`;
    case 'waiting': return `Waiting for players (${state.seats.filled}/${state.seats.needed})`;
    case 'active': return state.view.winnerTeam !== null ? 'Battle over' : `Turn ${state.view.turnNumber}`;
    case 'error': return `Error: ${state.message}`;
    case 'unreachable': return state.message;
  }
}
