// The lobby flow reducer: server messages and UI events in, screen state and
// the lobby view data out. Plain message fixtures only — no DOM, no Konva.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialLobbyFlow, lobbyFlow, projectLobbyView, TOAST_MS, type LobbyFlowEvent, type LobbyFlowState } from '../src/client/lobby-flow.js';
import type { RoomListEntry, RoomStateMsg, SeatState, ServerMsg } from '../src/net/protocol.js';
import { classPlaceholder, type CanonicalClass } from '../src/content/classes.js';

const DECKS = new Map([
  ['player_starter', { name: 'Starter', description: 'Basic.', cards: ['attack', 'attack', 'defend'] }],
  ['enemy_starter', { name: 'Enemy Starter', description: 'For the AI.', cards: ['attack'] }],
  ['shared_skirmish', { name: 'Skirmish', description: 'PvP.', cards: ['attack', 'ember'] }]
]);
const CLASSES = new Map<string, CanonicalClass>([
  ['hero', { name: 'Hero', description: 'Stands firm.', classType: 'player', maxHp: 40, energy: 3, handDraw: 4, initiativeBonus: 0, defaultDeck: 'player_starter' }],
  ['brute', { name: 'Brute', description: 'Hits hard.', classType: 'enemy', maxHp: 60, energy: 2, energyName: 'Rage', handDraw: 3, initiativeBonus: -1, trait: { kind: 'startingBlock', amount: 6 }, traitName: 'Thick Hide', defaultDeck: 'enemy_starter', largeImage: 'ork1.jpg' }],
  ['duelist', { name: 'Duelist', description: 'Either side.', classType: 'both', maxHp: 40, energy: 3, handDraw: 4, initiativeBonus: 2, defaultDeck: 'shared_skirmish', largeImage: 'duelist.png' }]
]);

function seat(index: number, overrides: Partial<SeatState> = {}): SeatState {
  return { index, name: `Seat ${index}`, team: index, controller: 'human', occupant: null, classId: 'hero', deckId: 'player_starter', ready: false, added: false, ...overrides };
}

/** A pve lobby: you (Ann) in seat 0 as host, the AI in seat 1. */
function pveRoom(overrides: Partial<RoomStateMsg> = {}): RoomStateMsg {
  return {
    t: 'room_state', roomId: 'room-1', mode: 'pve', status: 'lobby', hostSeat: 0, you: 0, lastResult: null,
    seats: [
      seat(0, { team: 0, occupant: { displayName: 'Ann', connected: true } }),
      seat(1, { team: 1, controller: 'ai', classId: 'brute', deckId: 'enemy_starter' })
    ],
    ...overrides
  };
}

/** A pvp lobby: Ann hosts seat 0, Bo in seat 1; `you` picks the viewer. */
function pvpRoom(you: number, overrides: Partial<RoomStateMsg> = {}): RoomStateMsg {
  return {
    t: 'room_state', roomId: 'room-2', mode: 'pvp', status: 'lobby', hostSeat: 0, you, lastResult: null,
    seats: [
      seat(0, { team: 0, occupant: { displayName: 'Ann', connected: true }, classId: 'duelist', deckId: 'shared_skirmish' }),
      seat(1, { team: 1, occupant: { displayName: 'Bo', connected: false }, classId: 'duelist', deckId: 'shared_skirmish', ready: true })
    ],
    ...overrides
  };
}

const server = (message: ServerMsg): LobbyFlowEvent => ({ type: 'server', message });
const established: ServerMsg = { t: 'session_established', playerId: 'p1', credential: 'cred-0000000000000000' };
const roomList = (rooms: RoomListEntry[] = []): ServerMsg => ({ t: 'room_list', rooms });

function run(state: LobbyFlowState, ...events: LobbyFlowEvent[]): LobbyFlowState {
  return events.reduce(lobbyFlow, state);
}

/** Named, connected, and browsing. */
function browsing(): LobbyFlowState {
  return run(initialLobbyFlow('Ann'), server(established), server(roomList()));
}

function view(state: LobbyFlowState) {
  return projectLobbyView(state, { decks: DECKS, classes: CLASSES });
}

// --- naming, connecting, browsing ---

test('with no saved name the flow starts in naming: only the name chip works', () => {
  const state = initialLobbyFlow(null);
  assert.equal(state.screen, 'naming');
  const v = view(state);
  assert.deepEqual(v.nameChip, { value: '', editable: true, highlighted: true });
  assert.equal(v.inert, true);
  assert.equal(v.rail.canCreate, false);
});

test('saving a name connects; with a saved name the flow starts connecting', () => {
  assert.equal(run(initialLobbyFlow(null), { type: 'name_saved', name: 'Ann' }).screen, 'connecting');
  assert.equal(initialLobbyFlow('Ann').screen, 'connecting');
  assert.equal(view(initialLobbyFlow('Ann')).nameChip.value, 'Ann');
});

test('a session with no seat is browsing: the room list feeds the rail', () => {
  const rooms: RoomListEntry[] = [
    { roomId: 'r1', mode: 'coop', status: 'lobby', hostName: 'Bo', seatsFilled: 1, seatsTotal: 2 },
    { roomId: 'r2', mode: 'pvp', status: 'lobby', hostName: 'Cy', seatsFilled: 2, seatsTotal: 2 },
    { roomId: 'r3', mode: 'pve', status: 'in_battle', hostName: 'Di', seatsFilled: 1, seatsTotal: 1 }
  ];
  const state = run(initialLobbyFlow('Ann'), server(established), server(roomList(rooms)));
  assert.equal(state.screen, 'browsing');
  const v = view(state);
  assert.equal(v.inert, false);
  assert.equal(v.rail.canCreate, true);
  assert.deepEqual(v.rail.rooms, [
    { roomId: 'r1', hostName: 'Bo', modeLabel: 'Co-op vs AI', pips: [true, false], inBattle: false, joinable: true, current: false },
    { roomId: 'r2', hostName: 'Cy', modeLabel: 'Player vs Player', pips: [true, true], inBattle: false, joinable: false, current: false },
    { roomId: 'r3', hostName: 'Di', modeLabel: 'Solo vs AI', pips: [true], inBattle: true, joinable: false, current: false }
  ]);
  assert.deepEqual(v.nameChip, { value: 'Ann', editable: true, highlighted: false });
});

test('renaming while browsing reconnects under the new name', () => {
  const state = run(browsing(), { type: 'name_saved', name: 'Annika' });
  assert.equal(state.screen, 'connecting');
  assert.equal(view(state).nameChip.value, 'Annika');
});

// --- lobby ---

test('a lobby room_state seats you: the chip is read-only and the seat strip shows each seat', () => {
  const state = run(browsing(), server(pvpRoom(1)));
  assert.equal(state.screen, 'lobby');
  const v = view(state);
  assert.equal(v.nameChip.editable, false);
  assert.deepEqual(v.seats, [
    { index: 0, label: 'Ann', isHost: true, isAi: false, isYou: false, open: false, connected: true, className: 'Duelist', deckName: null, ready: false, selectable: false, selected: false, removable: false },
    { index: 1, label: 'Bo', isHost: false, isAi: false, isYou: true, open: false, connected: false, className: 'Duelist', deckName: null, ready: true, selectable: true, selected: true, removable: false }
  ]);
  assert.deepEqual(v.readyButton, { label: 'Unready', ready: true });
  assert.deepEqual(v.start, { visible: false, enabled: false });
});

test('the rail marks the room you sit in, live from its snapshot; while seated you cannot create a room', () => {
  const other: RoomListEntry = { roomId: 'r9', mode: 'coop', status: 'lobby', hostName: 'Cy', seatsFilled: 1, seatsTotal: 2 };
  // Created after the last list arrived, so only the snapshot knows the room.
  const state = run(initialLobbyFlow('Ann'), server(established), server(roomList([other])), server(pvpRoom(0, { seats: [pvpRoom(0).seats[0]!, seat(1, { team: 1 })] })));
  const v = view(state);
  assert.deepEqual(v.rail.rooms.map(r => [r.roomId, r.current, r.pips]), [['r9', false, [true, false]], ['room-2', true, [true, false]]]);
  assert.equal(v.rail.rooms[1]!.hostName, 'Ann');
  assert.equal(v.rail.canCreate, false);
});

test('an open seat is not shown as disconnected', () => {
  const v = view(run(browsing(), server(pvpRoom(0, { seats: [pvpRoom(0).seats[0]!, seat(1, { team: 1 })] }))));
  assert.deepEqual([v.seats[1]!.open, v.seats[1]!.connected], [true, true]);
});

test('Start shows for the host and enables only when every human seat is filled and ready', () => {
  const open = pveRoom();
  assert.deepEqual(view(run(browsing(), server(open))).start, { visible: true, enabled: false });
  const ready = pveRoom({ seats: [seat(0, { team: 0, occupant: { displayName: 'Ann', connected: true }, ready: true }), open.seats[1]!] });
  assert.deepEqual(view(run(browsing(), server(ready))).start, { visible: true, enabled: true });
  const empty = pvpRoom(0, { seats: [seat(0, { occupant: { displayName: 'Ann', connected: true }, ready: true }), seat(1)] });
  assert.deepEqual(view(run(browsing(), server(empty))).start, { visible: true, enabled: false });
});

test('the gallery edits your own seat by default: every class in file order above every deck, picks highlighted', () => {
  const v = view(run(browsing(), server(pveRoom())));
  assert.deepEqual(v.gallery, {
    seat: 0,
    heading: 'Choose your class',
    classes: [
      { id: 'hero', name: 'Hero', description: 'Stands firm.', classType: 'player', stats: ['HP 40', 'Energy 3', 'Draw 4', 'Initiative +0'], trait: null, largeImageUrl: null, placeholder: classPlaceholder({ id: 'hero', name: 'Hero' }), picked: true },
      { id: 'brute', name: 'Brute', description: 'Hits hard.', classType: 'enemy', stats: ['HP 60', 'Rage 2', 'Draw 3', 'Initiative -1'], trait: { name: 'Thick Hide', text: 'Starts each battle with 6 block.' }, largeImageUrl: '/art/portraits/ork1.jpg', placeholder: classPlaceholder({ id: 'brute', name: 'Brute' }), picked: false },
      { id: 'duelist', name: 'Duelist', description: 'Either side.', classType: 'both', stats: ['HP 40', 'Energy 3', 'Draw 4', 'Initiative +2'], trait: null, largeImageUrl: '/art/portraits/duelist.png', placeholder: classPlaceholder({ id: 'duelist', name: 'Duelist' }), picked: false }
    ],
    deckHeading: 'Deck override (the class default is marked)',
    decks: [
      { id: 'player_starter', name: 'Starter', description: 'Basic.', cardCount: 3, picked: true, isDefault: true },
      { id: 'enemy_starter', name: 'Enemy Starter', description: 'For the AI.', cardCount: 1, picked: false, isDefault: false },
      { id: 'shared_skirmish', name: 'Skirmish', description: 'PvP.', cardCount: 2, picked: false, isDefault: false }
    ]
  });
});

test('a seat chip shows its class, and its deck only when the deck overrides the class default', () => {
  const overridden = pveRoom({ seats: [seat(0, { team: 0, occupant: { displayName: 'Ann', connected: true }, deckId: 'shared_skirmish' }), pveRoom().seats[1]!] });
  const v = view(run(browsing(), server(overridden)));
  assert.deepEqual(v.seats.map(s => [s.className, s.deckName]), [['Hero', 'Skirmish'], ['Brute', null]]);
  assert.deepEqual(v.gallery!.decks.map(d => [d.id, d.picked, d.isDefault]), [['player_starter', false, true], ['enemy_starter', false, false], ['shared_skirmish', true, false]]);
});

test('the host picking an AI chip points the gallery at that seat; a non-host cannot', () => {
  const hosted = run(browsing(), server(pveRoom()), { type: 'pick_seat', seat: 1 });
  const v = view(hosted);
  assert.equal(v.gallery!.seat, 1);
  assert.equal(v.gallery!.heading, 'Choose the class for AI seat Seat 1');
  assert.deepEqual(v.gallery!.classes.filter(c => c.picked).map(c => c.id), ['brute']);
  assert.deepEqual(v.gallery!.decks.filter(d => d.picked).map(d => d.id), ['enemy_starter']);
  assert.deepEqual(v.seats.map(s => [s.selectable, s.selected]), [[true, false], [true, true]]);
  // Back to your own seat.
  assert.equal(view(run(hosted, { type: 'pick_seat', seat: 0 })).gallery!.seat, 0);

  const coop: RoomStateMsg = { ...pvpRoom(1), seats: [...pvpRoom(1).seats, seat(2, { controller: 'ai', deckId: 'enemy_starter' })] };
  const guest = run(browsing(), server(coop), { type: 'pick_seat', seat: 2 });
  assert.equal(view(guest).gallery!.seat, 1);
});

test('the Host sees Add enemy and a remove control on added enemies only; guests see neither', () => {
  const withAdded = pveRoom({ seats: [...pveRoom().seats, seat(2, { team: 1, controller: 'ai', deckId: 'enemy_starter', added: true })] });
  const hosted = view(run(browsing(), server(withAdded)));
  assert.equal(hosted.addEnemy.visible, true);
  assert.deepEqual(hosted.seats.map(s => s.removable), [false, false, true]);

  const guestRoom: RoomStateMsg = { ...pvpRoom(1), seats: [...pvpRoom(1).seats, seat(2, { controller: 'ai', deckId: 'enemy_starter', added: true })] };
  const guest = view(run(browsing(), server(guestRoom)));
  assert.equal(guest.addEnemy.visible, false);
  assert.deepEqual(guest.seats.map(s => s.removable), [false, false, false]);

  const inBattle = view(run(browsing(), server({ ...withAdded, status: 'in_battle' })));
  assert.equal(inBattle.addEnemy.visible, false);
});

test('a refusal shows a toast with the server reason and changes nothing else', () => {
  const before = run(browsing(), server(pveRoom()));
  const after = run(before, server({ t: 'error', message: 'unknown deck: ghost' }));
  assert.equal(view(after).toast, 'unknown deck: ghost');
  assert.deepEqual({ ...after, toast: null }, { ...before, toast: null });
  // The toast clears when its own timer expires, and not on a stale one.
  const id = after.toast!.id;
  assert.equal(run(after, { type: 'toast_expired', id: id - 1 }).toast?.message, 'unknown deck: ghost');
  assert.equal(run(after, { type: 'toast_expired', id }).toast, null);
  assert.ok(TOAST_MS >= 3000 && TOAST_MS <= 5000);
});

test('leaving the lobby goes straight back to browsing', () => {
  const state = run(browsing(), server(pveRoom()), { type: 'left' });
  assert.equal(state.screen, 'browsing');
  assert.equal(view(state).seats.length, 0);
  assert.equal(view(state).gallery, null);
});

// --- battle, battle end, return ---

test('an in-battle room_state is the battle screen; updates track the turn', () => {
  const state = run(browsing(), server(pveRoom()), server(pveRoom({ status: 'in_battle' })),
    server({ t: 'update', events: [], view: { turnNumber: 3 }, validActions: [], ackSeq: null, turnMsRemaining: null }));
  assert.equal(state.screen, 'battle');
  assert.equal(state.battleTurn, 3);
});

test('a won battle is held behind the end banner: Victory for the winning team, with the turn count', () => {
  const inBattle = run(browsing(), server(pveRoom()), server(pveRoom({ status: 'in_battle' })),
    server({ t: 'update', events: [], view: { turnNumber: 7 }, validActions: [], ackSeq: null, turnMsRemaining: null }));
  const won = run(inBattle, server(pveRoom({ lastResult: { kind: 'won', winnerTeam: 0 } })));
  assert.equal(won.screen, 'battle_over');
  assert.deepEqual(view(won).banner, { title: 'Victory', detail: '7 turns', abandoned: false });
  const lost = run(inBattle, server(pveRoom({ lastResult: { kind: 'won', winnerTeam: 1 } })));
  assert.deepEqual(view(lost).banner, { title: 'Defeat', detail: '7 turns', abandoned: false });
});

test('an abandoned battle shows why it stopped', () => {
  const state = run(browsing(), server(pvpRoom(0, { status: 'in_battle' })), server(pvpRoom(0, { lastResult: { kind: 'abandoned' } })));
  assert.equal(state.screen, 'battle_over');
  assert.deepEqual(view(state).banner, { title: 'Battle abandoned — a player left', detail: '', abandoned: true });
});

test('room_states during battle_over update the stored lobby silently; Return shows it with a result strip', () => {
  const over = run(browsing(), server(pvpRoom(0, { status: 'in_battle' })),
    server({ t: 'update', events: [], view: { turnNumber: 4 }, validActions: [], ackSeq: null, turnMsRemaining: null }),
    server(pvpRoom(0, { lastResult: { kind: 'won', winnerTeam: 0 } })));
  const changed = pvpRoom(0, { lastResult: { kind: 'won', winnerTeam: 0 }, seats: [pvpRoom(0).seats[0]!, seat(1, { team: 1, occupant: { displayName: 'Bo', connected: true }, deckId: 'player_starter', ready: true })] });
  const still = run(over, server(changed));
  assert.equal(still.screen, 'battle_over');
  const back = run(still, { type: 'return_to_lobby' });
  assert.equal(back.screen, 'lobby');
  const v = view(back);
  assert.deepEqual([v.seats[1]!.className, v.seats[1]!.deckName], ['Hero', null]);
  assert.deepEqual(v.resultStrip, { outcome: 'Victory', tone: 'win', detail: '4 turns. Same seats — change classes or decks, or ready up for a rematch.' });
  assert.equal(view(run(back, { type: 'dismiss_result' })).resultStrip, null);
});

test('leaving from the battle goes straight to browsing', () => {
  const state = run(browsing(), server(pveRoom({ status: 'in_battle' })), { type: 'left' });
  assert.equal(state.screen, 'browsing');
});

// --- reconnecting and identity failures ---

test('a dropped connection shows the reconnecting overlay, and resuming returns to the prior screen', () => {
  const lobby = run(browsing(), server(pveRoom()));
  const dropped = run(lobby, { type: 'transport_dropped' });
  assert.equal(dropped.screen, 'reconnecting');
  assert.equal(view(dropped).inert, true);
  const diagnosed = run(dropped, { type: 'transport_unreachable', message: 'Could not reach the game server at h:1.' });
  assert.deepEqual(view(diagnosed).overlay, { message: 'Reconnecting…', diagnostic: 'Could not reach the game server at h:1.' });
  const back = run(diagnosed, server({ t: 'session_resumed', playerId: 'p1' }), server(pveRoom()));
  assert.equal(back.screen, 'lobby');
  assert.equal(view(back).overlay, null);
});

test('a battle that ended while you were away is held behind the banner on resume', () => {
  const battle = run(browsing(), server(pveRoom({ status: 'in_battle' })));
  const state = run(battle, { type: 'transport_dropped' }, server({ t: 'session_resumed', playerId: 'p1' }),
    server(pveRoom({ lastResult: { kind: 'abandoned' } })));
  assert.equal(state.screen, 'battle_over');
});

test('an identity failure lands in browsing with a notice once the fresh session is up', () => {
  const lobby = run(browsing(), server(pveRoom()), { type: 'transport_dropped' });
  const failed = run(lobby, server({ t: 'identity_error', reason: 'session_expired', message: 'expired' }));
  assert.equal(view(failed).notice, 'Your session ended — you left the room.');
  const fresh = run(failed, server(established), server(roomList()));
  assert.equal(fresh.screen, 'browsing');
  assert.equal(view(fresh).seats.length, 0);
  assert.equal(view(fresh).notice, 'Your session ended — you left the room.');
  // The notice goes once you act again.
  assert.equal(view(run(fresh, { type: 'dismiss_notice' })).notice, null);
});

test('connecting shows the endpoint diagnostic when the server cannot be reached', () => {
  const state = run(initialLobbyFlow('Ann'), { type: 'transport_unreachable', message: 'Could not reach the game server at h:1.' });
  assert.equal(state.screen, 'connecting');
  assert.deepEqual(view(state).overlay, { message: 'Connecting…', diagnostic: 'Could not reach the game server at h:1.' });
});

test('a refusal while browsing still shows its toast', () => {
  const state = run(browsing(), server({ t: 'error', message: 'that room is full' }));
  assert.equal(state.screen, 'browsing');
  assert.equal(view(state).toast, 'that room is full');
});

test('a drop while holding the end banner resumes to the held banner, and Return still shows the result', () => {
  const over = run(browsing(), server(pveRoom({ status: 'in_battle' })), server(pveRoom({ lastResult: { kind: 'won', winnerTeam: 0 } })));
  const resumed = run(over, { type: 'transport_dropped' }, server({ t: 'session_resumed', playerId: 'p1' }), server(pveRoom({ lastResult: { kind: 'won', winnerTeam: 0 } })));
  assert.equal(resumed.screen, 'battle_over');
  assert.equal(view(resumed).banner!.title, 'Victory');
  assert.equal(view(run(resumed, { type: 'return_to_lobby' })).resultStrip!.outcome, 'Victory');
});
