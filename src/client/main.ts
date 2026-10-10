/**
 * Client bootstrap (presentation only). The connection client owns the one
 * WebSocket (Player session, lobby, and battle traffic); the lobby flow
 * reducer turns its messages and the player's clicks into the current
 * screen; the DOM lobby and the Konva battle screen render it. The Konva
 * stage is created once and shown or hidden; the lobby DOM shows whenever the
 * battle doesn't.
 *
 * The event-batch animator drives presentation locking and ordered event
 * playback; committed board state changes only when a batch finishes.
 */
import { ConnectionClient, deriveServerUrl, type ConnectionEvent } from './connection-client.js';
import type { ClientSocket } from './socket-channel.js';
import { healthUrlFor, probeGameHealth } from './connection-diagnostics.js';
import { battleEventMs, EventBatchAnimator } from './event-batch-animator.js';
import { settings } from '../content/data/settings.js';
import { createBattleScreen } from './battle-screen.js';
import { createKonvaBattleStage } from './battle-stage.js';
import { initialLobbyFlow, lobbyFlow, projectLobbyView, TOAST_MS, type EndBannerView, type LobbyFlowEvent, type LobbyFlowState } from './lobby-flow.js';
import { createLobbyDom } from './lobby-view.js';
import { loadContentCatalog } from '../content/catalog.js';
import type { ServerMsg } from '../net/protocol.js';
import type { ValidAction } from '../rules/types.js';
import type { BattleView } from '../session/battle-session.js';

const DISPLAY_NAME_KEY = 'darkest-age:display-name';
const LEAVE_CONFIRM = 'Leave? This ends the battle for everyone.';

// Content is shared server+client code: card names, costs, effect summaries,
// and the canonical classes and decks the gallery shows, for rendering only.
const catalog = loadContentCatalog();
const cards = new Map(catalog.cards.map(card => [card.id, card]));

// Konva stage: fills the window, drawing the whole battle screen at a fixed
// logical resolution scaled to fit. Hidden until a battle shows.
const stageContainer = document.createElement('div');
stageContainer.id = 'battle-stage';
stageContainer.style.display = 'none';
document.body.append(stageContainer);
const stage = createKonvaBattleStage(stageContainer, window);

const screen = createBattleScreen({
  stage,
  cards,
  classes: catalog.classes,
  onIntent: intent => { connection.submitIntent(intent); },
  onLeave: () => {
    if (!window.confirm(LEAVE_CONFIRM)) return;
    connection.send({ t: 'leave' });
    animator.reset();
    dispatch({ type: 'left' });
  },
  onReturnToLobby: () => dispatch({ type: 'return_to_lobby' }),
  vulnerablePercentPerStack: settings.vulnerablePercentPerStack
});

// Event-batch animator: authoritative updates containing events play their
// events in order, each held for its own time (`battleEventMs`: a roll holds
// longer than the rest, and an AI seat's turn start holds for its think time; all from settings.json); the view commits only after the final event
// finishes, and input stays locked while a batch animates. Empty updates
// (e.g. resume snapshots) commit immediately with no fake animation. Each
// event's feedback tweens (battle-stage.ts) finish inside its hold.
/** The latest authoritative update, committed when the animator reaches it. */
let latest: { view: BattleView; validActions: ValidAction[]; turnMsRemaining: number | null } | null = null;
/** Wall-clock deadline for the active human turn, if the server sent one. */
let turnDeadline: number | null = null;
let animating = false;

function noteTurnTime(msRemaining: number | null): void {
  turnDeadline = msRemaining === null ? null : performance.now() + msRemaining;
}

// The header's remaining time ticks between authoritative commits.
window.setInterval(() => {
  if (turnDeadline !== null) screen.updateTurnTime(Math.max(0, turnDeadline - performance.now()));
}, 1000);

const animator = new EventBatchAnimator({
  clock: { schedule: (fn, delayMs) => window.setTimeout(fn, delayMs), cancel: id => window.clearTimeout(id) },
  // The latest view's controllers: an AI seat's turn start holds `aiThinkMs` longer. Controllers never change mid-battle.
  eventMs: event => battleEventMs(event, settings, index => latest?.view.combatants[index]?.controller === 'ai'),
  onEventPlayed: played => screen.showEvent(played),
  onCommit: commit => {
    if (latest && commit.view === latest.view && flow.room) {
      noteTurnTime(latest.turnMsRemaining);
      screen.commit(latest.view, latest.validActions, latest.turnMsRemaining, flow.room.you);
    }
  },
  onLockChange: locked => {
    animating = locked;
    applyBattleLock();
    // A won battle's banner waits for its final batch to finish playing.
    if (!locked) showPendingBanner();
  }
});

// --- connection ---

const serverUrl = deriveServerUrl(window.location.search, window.location.origin);
const connection = new ConnectionClient({
  serverUrl,
  socketFactory: createWebSocketAdapter,
  clock: { schedule: (fn, delayMs) => { window.setTimeout(fn, delayMs); } },
  storage: window.sessionStorage,
  displayName: () => flow.displayName,
  // Classifies transport failures by probing the server's HTTP health
  // endpoint: server unavailable vs not-the-game vs WebSocket-only.
  httpProbe: () => probeGameHealth(async url => {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    return { status: res.status, body: await res.text() };
  }, healthUrlFor(serverUrl)),
  openTimeoutMs: 5000,
  onEvent: onConnectionEvent
});

function onConnectionEvent(event: ConnectionEvent): void {
  switch (event.kind) {
    case 'connecting': return;
    case 'dropped': dispatch({ type: 'transport_dropped' }); return;
    case 'unreachable': dispatch({ type: 'transport_unreachable', message: event.message }); return;
    case 'message': onServerMessage(event.message); return;
  }
}

/** Maps the browser WebSocket onto the ClientSocket surface the connection drives. */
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

// --- the lobby flow ---

let flow: LobbyFlowState = initialLobbyFlow(readSavedName());
/** A battle's first update resets the battle screen. */
let freshBattle = false;
/** The end banner, waiting for the final batch to finish animating. */
let pendingBanner: EndBannerView | null = null;

const lobby = createLobbyDom(document.body, {
  saveName: name => {
    const renaming = flow.screen === 'browsing';
    saveName(name);
    dispatch({ type: 'name_saved', name });
    if (renaming) connection.renewSession();
    else connection.connect();
  },
  createRoom: mode => { connection.send({ t: 'create_room', mode }); },
  joinRoom: roomId => { connection.send({ t: 'join_room', roomId }); },
  leave: () => {
    connection.send({ t: 'leave' });
    dispatch({ type: 'left' });
  },
  setReady: ready => { connection.send({ t: 'set_ready', ready }); },
  start: () => { connection.send({ t: 'start' }); },
  pickSeat: seat => dispatch({ type: 'pick_seat', seat }),
  pickClass: classId => {
    const room = flow.room;
    const seat = projectLobbyView(flow, catalog).gallery?.seat;
    if (!room || seat === undefined) return;
    connection.send(seat === room.you ? { t: 'select_class', classId } : { t: 'set_ai_class', seat, classId });
  },
  pickDeck: deckId => {
    const room = flow.room;
    const seat = projectLobbyView(flow, catalog).gallery?.seat;
    if (!room || seat === undefined) return;
    connection.send(seat === room.you ? { t: 'select_deck', deckId } : { t: 'set_ai_deck', seat, deckId });
  },
  addEnemy: () => { connection.send({ t: 'add_enemy' }); },
  removeEnemy: seat => { connection.send({ t: 'remove_enemy', seat }); },
  dismissResult: () => dispatch({ type: 'dismiss_result' }),
  dismissNotice: () => dispatch({ type: 'dismiss_notice' })
});

function onServerMessage(message: ServerMsg): void {
  const before = flow;
  dispatch({ type: 'server', message });
  if (message.t === 'room_state' && flow.screen === 'battle' && before.screen !== 'battle' && !(before.screen === 'reconnecting' && before.beforeDrop === 'battle')) {
    freshBattle = true;
  }
  if (message.t === 'update' && (flow.screen === 'battle' || flow.screen === 'reconnecting')) {
    playUpdate(message);
  }
  if (flow.screen === 'battle_over' && before.screen !== 'battle_over') endBattle();
}

/** Feeds one authoritative update to the animator; a new battle's first one resets the screen. */
function playUpdate(update: Extract<ServerMsg, { t: 'update' }>): void {
  if (freshBattle) {
    freshBattle = false;
    animator.reset();
    screen.reset();
    turnDeadline = null;
    pendingBanner = null;
  }
  latest = { view: update.view as BattleView, validActions: update.validActions as ValidAction[], turnMsRemaining: update.turnMsRemaining };
  animator.applyUpdate({ events: update.events, view: update.view, validActions: update.validActions, ackSeq: update.ackSeq, turnMsRemaining: update.turnMsRemaining });
}

/** The battle ended: hold the final board behind the end banner. */
function endBattle(): void {
  turnDeadline = null;
  const banner = projectLobbyView(flow, catalog).banner;
  if (!banner) return;
  if (banner.abandoned) {
    // An abandon arrives over a live board: stop playback at once.
    animator.reset();
    screen.showEndBanner(banner);
    return;
  }
  pendingBanner = banner;
  if (!animating) showPendingBanner();
}

function showPendingBanner(): void {
  if (!pendingBanner || flow.screen !== 'battle_over') return;
  screen.showEndBanner(pendingBanner);
  pendingBanner = null;
}

/** Battle input also locks while the connection is down. */
function applyBattleLock(): void {
  screen.setLocked(animating || flow.screen === 'reconnecting');
}

let toastTimer: number | null = null;

function dispatch(event: LobbyFlowEvent): void {
  const previousToast = flow.toast;
  flow = lobbyFlow(flow, event);
  if (flow.toast && flow.toast !== previousToast) {
    const id = flow.toast.id;
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => dispatch({ type: 'toast_expired', id }), TOAST_MS);
  }
  render();
}

function render(): void {
  const battleScreens = new Set(['battle', 'battle_over']);
  const showBattle = battleScreens.has(flow.screen) || (flow.screen === 'reconnecting' && battleScreens.has(flow.beforeDrop ?? ''));
  stageContainer.style.display = showBattle ? '' : 'none';
  if (!showBattle) turnDeadline = null;
  applyBattleLock();
  lobby.render(projectLobbyView(flow, catalog), !showBattle);
}

function readSavedName(): string | null {
  try {
    return window.localStorage.getItem(DISPLAY_NAME_KEY);
  } catch {
    return null;
  }
}

function saveName(name: string): void {
  try {
    window.localStorage.setItem(DISPLAY_NAME_KEY, name);
  } catch {
    // Storage unavailable: the name lasts for this page only.
  }
}

render();
if (flow.screen === 'connecting') connection.connect();
