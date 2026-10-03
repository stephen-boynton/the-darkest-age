/**
 * The client's lobby flow: a pure reducer from server messages and UI events
 * to the screen the player is on, plus a projection of the view data the DOM
 * lobby renders. No DOM, no Konva, no timers, so every transition is testable
 * with plain fixtures. It imports only `net` types and content types.
 *
 * Screens: `naming` (no saved name; nothing connects), `connecting`,
 * `reconnecting` (overlay over the prior screen), `browsing` (session bound,
 * no seat), `lobby`, `battle`, and `battle_over` (the final board held behind
 * the end banner until the player returns to the lobby).
 */
import type { LastResult, RoomListEntry, RoomStateMsg, ServerMsg } from '../net/protocol.js';
import type { CanonicalDeck } from '../content/catalog.js';
import { classImageUrl } from '../content/art.js';
import { classPlaceholder, describeTrait, energyNameOf, type CanonicalClass, type ClassType } from '../content/classes.js';

export type LobbyScreen = 'naming' | 'connecting' | 'reconnecting' | 'browsing' | 'lobby' | 'battle' | 'battle_over';

/** How long a refusal toast shows. */
export const TOAST_MS = 4000;

export const SESSION_ENDED_NOTICE = 'Your session ended — you left the room.';

export interface LobbyFlowState {
  screen: LobbyScreen;
  displayName: string | null;
  rooms: readonly RoomListEntry[];
  /** The latest snapshot of the room you sit in, while seated. */
  room: RoomStateMsg | null;
  /** The screen a reconnect returns to. */
  beforeDrop: LobbyScreen | null;
  /** The combatant index the gallery edits: your own seat when null. */
  gallerySeat: number | null;
  /** The last turn number the battle reached, for the end banner and result strip. */
  battleTurn: number | null;
  /** The result the end banner shows, and the strip shows after Return. */
  heldResult: LastResult | null;
  showResultStrip: boolean;
  toast: { id: number; message: string } | null;
  notice: string | null;
  /** The latest endpoint diagnostic while connecting or reconnecting. */
  diagnostic: string | null;
}

export type LobbyFlowEvent =
  | { type: 'server'; message: ServerMsg }
  | { type: 'name_saved'; name: string }
  | { type: 'transport_dropped' }
  | { type: 'transport_unreachable'; message: string }
  | { type: 'pick_seat'; seat: number }
  /** The player left their room, from the lobby or the battle. */
  | { type: 'left' }
  | { type: 'return_to_lobby' }
  | { type: 'dismiss_result' }
  | { type: 'dismiss_notice' }
  | { type: 'toast_expired'; id: number };

export function initialLobbyFlow(savedName: string | null): LobbyFlowState {
  return {
    screen: savedName ? 'connecting' : 'naming',
    displayName: savedName,
    rooms: [],
    room: null,
    beforeDrop: null,
    gallerySeat: null,
    battleTurn: null,
    heldResult: null,
    showResultStrip: false,
    toast: null,
    notice: null,
    diagnostic: null
  };
}

const SEATED: ReadonlySet<LobbyScreen> = new Set(['lobby', 'battle', 'battle_over']);

export function lobbyFlow(state: LobbyFlowState, event: LobbyFlowEvent): LobbyFlowState {
  switch (event.type) {
    case 'server':
      return onServer(state, event.message);
    case 'name_saved':
      // The chip is read-only while seated.
      if (state.screen !== 'naming' && state.screen !== 'browsing') return state;
      return { ...state, displayName: event.name, screen: 'connecting', diagnostic: null };
    case 'transport_dropped':
      if (state.screen === 'naming' || state.screen === 'connecting' || state.screen === 'reconnecting') return state;
      return { ...state, screen: 'reconnecting', beforeDrop: state.screen };
    case 'transport_unreachable':
      return { ...state, diagnostic: event.message };
    case 'pick_seat': {
      const room = state.room;
      if (!room || state.screen !== 'lobby') return state;
      if (event.seat === room.you) return { ...state, gallerySeat: null };
      const picked = room.seats[event.seat];
      if (room.hostSeat !== room.you || picked?.controller !== 'ai') return state;
      return { ...state, gallerySeat: event.seat };
    }
    case 'left':
      return { ...state, screen: 'browsing', room: null, gallerySeat: null, heldResult: null, showResultStrip: false };
    case 'return_to_lobby':
      if (state.screen !== 'battle_over') return state;
      return state.room
        ? { ...state, screen: 'lobby', gallerySeat: null, showResultStrip: state.heldResult !== null }
        : { ...state, screen: 'browsing', heldResult: null };
    case 'dismiss_result':
      return { ...state, showResultStrip: false };
    case 'dismiss_notice':
      return { ...state, notice: null };
    case 'toast_expired':
      return state.toast?.id === event.id ? { ...state, toast: null } : state;
  }
}

function onServer(state: LobbyFlowState, message: ServerMsg): LobbyFlowState {
  switch (message.t) {
    case 'session_established':
    case 'session_resumed':
      // The room_list or room_state that follows decides the screen.
      return { ...state, diagnostic: null };
    case 'room_list': {
      // Only an unseated socket is sent the list.
      if (state.screen === 'naming') return { ...state, rooms: message.rooms };
      if (state.screen === 'battle_over') return { ...state, rooms: message.rooms, room: null };
      return { ...state, rooms: message.rooms, screen: 'browsing', room: null, gallerySeat: null, beforeDrop: null };
    }
    case 'room_state':
      return onRoomState(state, message);
    case 'update': {
      const turn = (message.view as { turnNumber?: unknown } | null)?.turnNumber;
      return typeof turn === 'number' ? { ...state, battleTurn: turn } : state;
    }
    case 'error':
      return withToast(state, message.message);
    case 'identity_error':
      if (message.reason === 'invalid_message') return withToast(state, message.message);
      // The connection establishes a fresh session; the list that follows lands us browsing.
      return { ...state, screen: 'connecting', room: null, gallerySeat: null, beforeDrop: null, heldResult: null, showResultStrip: false, notice: SESSION_ENDED_NOTICE };
    case 'rejected':
      return state;
  }
}

/** A refusal's toast, replacing any showing one; nothing else changes. */
function withToast(state: LobbyFlowState, message: string): LobbyFlowState {
  return { ...state, toast: { id: (state.toast?.id ?? 0) + 1, message } };
}

function onRoomState(state: LobbyFlowState, room: RoomStateMsg): LobbyFlowState {
  if (state.screen === 'battle_over') return { ...state, room };
  // A drop while holding the end banner resumes to it, whatever changed meanwhile.
  if (state.screen === 'reconnecting' && state.beforeDrop === 'battle_over') return { ...state, room, screen: 'battle_over', beforeDrop: null };
  const wasBattle = state.screen === 'battle' || (state.screen === 'reconnecting' && state.beforeDrop === 'battle');
  if (room.status === 'in_battle') {
    const fresh = !wasBattle;
    return { ...state, room, screen: 'battle', beforeDrop: null, gallerySeat: null, showResultStrip: false, ...(fresh ? { battleTurn: null, heldResult: null } : {}) };
  }
  if (wasBattle) {
    // The battle ended: hold the final board behind the end banner.
    return { ...state, room, screen: 'battle_over', beforeDrop: null, heldResult: room.lastResult };
  }
  // A seat that no longer exists for the gallery falls back to your own.
  const gallerySeat = state.gallerySeat !== null && room.hostSeat === room.you && room.seats[state.gallerySeat]?.controller === 'ai' ? state.gallerySeat : null;
  return { ...state, room, screen: 'lobby', beforeDrop: null, gallerySeat };
}

// --- projection ---

export const MODE_LABELS: Readonly<Record<RoomStateMsg['mode'], string>> = { pve: 'Solo vs AI', coop: 'Co-op vs AI', pvp: 'Player vs Player' };

export interface RailRoom {
  roomId: string;
  hostName: string;
  modeLabel: string;
  /** One pip per human seat: filled or open. */
  pips: boolean[];
  inBattle: boolean;
  joinable: boolean;
  current: boolean;
}

export interface SeatChip {
  index: number;
  /** The occupant's name, the AI combatant's name, or "Open". */
  label: string;
  isHost: boolean;
  isAi: boolean;
  isYou: boolean;
  open: boolean;
  /** False only for an occupant whose connection dropped. */
  connected: boolean;
  className: string;
  /** The seat's deck, shown only when it overrides the class's default deck. */
  deckName: string | null;
  /** Ready state of a seated human; null for AI and open seats. */
  ready: boolean | null;
  /** Whether clicking it points the gallery at it. */
  selectable: boolean;
  selected: boolean;
  /** Whether it shows a remove control: an enemy the Host added, while in the lobby. */
  removable: boolean;
}

export interface GalleryClass {
  id: string;
  name: string;
  description: string;
  classType: ClassType;
  /** HP, energy (under its flavor name), hand draw, and the signed initiative bonus. */
  stats: string[];
  /** The class trait's name and generated rules text; null when it has none. */
  trait: { name: string; text: string } | null;
  /** The large image, or null when none is served: the placeholder shows without a request. */
  largeImageUrl: string | null;
  /** What shows when there is no image, or it fails to load. */
  placeholder: { initials: string; tint: string };
  picked: boolean;
}

export interface GalleryDeck {
  id: string;
  name: string;
  description: string;
  cardCount: number;
  picked: boolean;
  /** The picked class's default deck. */
  isDefault: boolean;
}

export interface LobbyView {
  screen: LobbyScreen;
  nameChip: { value: string; editable: boolean; highlighted: boolean };
  /** Nothing but the name chip takes input. */
  inert: boolean;
  rail: { rooms: RailRoom[]; canCreate: boolean };
  roomTitle: string | null;
  seats: SeatChip[];
  gallery: { seat: number; heading: string; classes: GalleryClass[]; deckHeading: string; decks: GalleryDeck[] } | null;
  readyButton: { label: 'Ready' | 'Unready'; ready: boolean } | null;
  start: { visible: boolean; enabled: boolean };
  /** The Host's control for adding an AI enemy seat. */
  addEnemy: { visible: boolean };
  resultStrip: { outcome: string; tone: 'win' | 'loss' | 'abandoned'; detail: string } | null;
  toast: string | null;
  notice: string | null;
  /** The connecting or reconnecting overlay. */
  overlay: { message: string; diagnostic: string | null } | null;
  /** The end banner over the held battle board. */
  banner: EndBannerView | null;
}

/** The bundled content the lobby shows: every class and deck, in file order. */
export interface LobbyContent {
  decks: ReadonlyMap<string, CanonicalDeck>;
  classes: ReadonlyMap<string, CanonicalClass>;
}

export function projectLobbyView(state: LobbyFlowState, content: LobbyContent): LobbyView {
  const seated = SEATED.has(state.screen) || (state.screen === 'reconnecting' && state.beforeDrop !== null && SEATED.has(state.beforeDrop));
  const room = seated ? state.room : null;
  const inert = state.screen === 'naming' || state.screen === 'connecting' || state.screen === 'reconnecting';
  return {
    screen: state.screen,
    nameChip: {
      value: state.displayName ?? '',
      editable: state.screen === 'naming' || state.screen === 'browsing',
      highlighted: state.screen === 'naming'
    },
    inert,
    rail: {
      rooms: railEntries(state.rooms, room).map(entry => railRoom(entry, room, inert)),
      canCreate: !inert && room === null
    },
    roomTitle: room ? `${MODE_LABELS[room.mode]} room` : null,
    seats: room && state.screen !== 'battle' ? seatChips(state, room, content) : [],
    gallery: room && state.screen === 'lobby' ? gallery(state, room, content) : null,
    readyButton: room && state.screen === 'lobby' ? readyButton(room) : null,
    start: startButton(state, room),
    addEnemy: { visible: room !== null && state.screen === 'lobby' && isHost(room) },
    resultStrip: state.screen === 'lobby' && state.showResultStrip ? resultStrip(state) : null,
    toast: state.toast?.message ?? null,
    notice: state.notice,
    overlay: state.screen === 'connecting' || state.screen === 'reconnecting'
      ? { message: state.screen === 'connecting' ? 'Connecting…' : 'Reconnecting…', diagnostic: state.diagnostic }
      : null,
    banner: state.screen === 'battle_over' ? banner(state) : null
  };
}

/**
 * The Room list with your own room's entry taken from its latest snapshot:
 * a seated socket is sent no lists, so only the snapshot is current.
 */
function railEntries(rooms: readonly RoomListEntry[], room: RoomStateMsg | null): RoomListEntry[] {
  if (!room) return [...rooms];
  const humans = room.seats.filter(seat => seat.controller === 'human');
  const own: RoomListEntry = {
    roomId: room.roomId,
    mode: room.mode,
    status: room.status,
    hostName: room.seats[room.hostSeat]?.occupant?.displayName ?? 'Player',
    seatsFilled: humans.filter(seat => seat.occupant).length,
    seatsTotal: humans.length
  };
  return rooms.some(entry => entry.roomId === room.roomId)
    ? rooms.map(entry => (entry.roomId === room.roomId ? own : entry))
    : [...rooms, own];
}

function railRoom(entry: RoomListEntry, room: RoomStateMsg | null, inert: boolean): RailRoom {
  const current = room?.roomId === entry.roomId;
  return {
    roomId: entry.roomId,
    hostName: entry.hostName,
    modeLabel: MODE_LABELS[entry.mode],
    pips: Array.from({ length: entry.seatsTotal }, (_, i) => i < entry.seatsFilled),
    inBattle: entry.status === 'in_battle',
    joinable: !inert && !current && entry.status === 'lobby' && entry.seatsFilled < entry.seatsTotal,
    current
  };
}

function isHost(room: RoomStateMsg): boolean {
  return room.hostSeat === room.you;
}

function editedSeat(state: LobbyFlowState, room: RoomStateMsg): number {
  return state.gallerySeat ?? room.you;
}

function seatChips(state: LobbyFlowState, room: RoomStateMsg, { decks, classes }: LobbyContent): SeatChip[] {
  const edited = editedSeat(state, room);
  const lobby = state.screen === 'lobby';
  return room.seats.map(seat => {
    const isAi = seat.controller === 'ai';
    const selectable = lobby && (seat.index === room.you || (isAi && isHost(room)));
    const klass = classes.get(seat.classId);
    return {
      index: seat.index,
      label: isAi ? seat.name : seat.occupant?.displayName ?? 'Open',
      isHost: seat.index === room.hostSeat,
      isAi,
      isYou: seat.index === room.you,
      open: !isAi && !seat.occupant,
      connected: seat.occupant?.connected ?? true,
      className: klass?.name ?? seat.classId,
      deckName: seat.deckId === klass?.defaultDeck ? null : decks.get(seat.deckId)?.name ?? seat.deckId,
      ready: !isAi && seat.occupant ? seat.ready : null,
      selectable,
      selected: lobby && seat.index === edited,
      removable: lobby && isHost(room) && seat.added
    };
  });
}

function gallery(state: LobbyFlowState, room: RoomStateMsg, { decks, classes }: LobbyContent): LobbyView['gallery'] {
  const seatIndex = editedSeat(state, room);
  const seat = room.seats[seatIndex]!;
  const defaultDeck = classes.get(seat.classId)?.defaultDeck;
  return {
    seat: seatIndex,
    heading: seatIndex === room.you ? 'Choose your class' : `Choose the class for AI seat ${seat.name}`,
    classes: [...classes].map(([id, klass]) => ({
      id, name: klass.name, description: klass.description, classType: klass.classType,
      stats: [`HP ${klass.maxHp}`, `${energyNameOf(klass)} ${klass.energy}`, `Draw ${klass.handDraw}`, `Initiative ${signed(klass.initiativeBonus)}`],
      trait: klass.trait && klass.traitName !== undefined ? { name: klass.traitName, text: describeTrait(klass.trait) } : null,
      largeImageUrl: classImageUrl(klass.largeImage),
      placeholder: classPlaceholder({ id, name: klass.name }),
      picked: id === seat.classId
    })),
    deckHeading: 'Deck override (the class default is marked)',
    decks: [...decks].map(([id, deck]) => ({
      id, name: deck.name, description: deck.description, cardCount: deck.cards.length, picked: id === seat.deckId, isDefault: id === defaultDeck
    }))
  };
}

/** "+2", "+0", "-1". */
function signed(value: number): string {
  return value < 0 ? String(value) : `+${value}`;
}

function readyButton(room: RoomStateMsg): LobbyView['readyButton'] {
  const ready = room.seats[room.you]?.ready ?? false;
  return { label: ready ? 'Unready' : 'Ready', ready };
}

function startButton(state: LobbyFlowState, room: RoomStateMsg | null): LobbyView['start'] {
  if (!room || state.screen !== 'lobby' || !isHost(room)) return { visible: false, enabled: false };
  const humans = room.seats.filter(seat => seat.controller === 'human');
  return { visible: true, enabled: humans.every(seat => seat.occupant && seat.ready) };
}

/** The end banner's content, shared with the battle screen that draws it. */
export interface EndBannerView {
  title: string;
  detail: string;
  abandoned: boolean;
}

/** Victory or Defeat from the winning team versus yours. */
function outcome(state: LobbyFlowState): { title: string; tone: 'win' | 'loss' | 'abandoned' } | null {
  const result = state.heldResult;
  if (!result) return null;
  if (result.kind === 'abandoned') return { title: 'Battle abandoned — a player left', tone: 'abandoned' };
  const yourTeam = state.room?.seats[state.room.you]?.team;
  return result.winnerTeam === yourTeam ? { title: 'Victory', tone: 'win' } : { title: 'Defeat', tone: 'loss' };
}

function turns(state: LobbyFlowState): string {
  return state.battleTurn === null ? '' : `${state.battleTurn} ${state.battleTurn === 1 ? 'turn' : 'turns'}`;
}

function banner(state: LobbyFlowState): LobbyView['banner'] {
  const result = outcome(state);
  if (!result) return { title: 'Battle over', detail: turns(state), abandoned: false };
  return { title: result.title, detail: result.tone === 'abandoned' ? '' : turns(state), abandoned: result.tone === 'abandoned' };
}

function resultStrip(state: LobbyFlowState): LobbyView['resultStrip'] {
  const result = outcome(state);
  if (!result) return null;
  const hint = 'Same seats — change classes or decks, or ready up for a rematch.';
  if (result.tone === 'abandoned') return { outcome: 'Battle abandoned', tone: 'abandoned', detail: `A player left. ${hint}` };
  return { outcome: result.title, tone: result.tone, detail: `${turns(state)}. ${hint}` };
}
