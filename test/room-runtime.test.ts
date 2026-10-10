// Room lobby lifecycle through the room runtime's public seam: what each
// socket receives on the wire. Browsing, creating, joining, seats, the Host,
// ready and start, deck selection, and refusals.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBattleSessionFromSpecs } from '../src/session/index.js';
import type { CombatantSpec, RulesConfig } from '../src/rules/types.js';
import { DEFAULT_SETTINGS } from '../src/content/settings.js';
import { aiOpensForTheWin, createRoom, FakeSocket, joinRoom, lastError, lobbyRuntime, oneHitFromVictory, player, readyAndStart } from './lobby-fixtures.js';

// --- browsing and the room list ---

test('a fresh session is browsing and gets the room list at once', () => {
  const { runtime } = lobbyRuntime();
  const { socket } = player(runtime, 'Ann');
  assert.deepEqual(socket.rooms, []);
});

test('creating a room makes the creator its Host in the first human seat, with mode-default decks', () => {
  const { runtime } = lobbyRuntime();
  const { socket } = player(runtime, 'Ann');
  createRoom(runtime, socket, 'coop');
  assert.deepEqual(socket.room, {
    t: 'room_state', roomId: 'room-3', mode: 'coop', status: 'lobby', hostSeat: 0, you: 0, lastResult: null,
    seats: [
      { index: 0, name: 'Warden', team: 0, controller: 'human', occupant: { displayName: 'Ann', connected: true }, classId: 'skirmisher', deckId: 'coop_skirmish', ready: false, added: false },
      { index: 1, name: 'Pyre', team: 0, controller: 'human', occupant: null, classId: 'skirmisher', deckId: 'coop_skirmish', ready: false, added: false },
      { index: 2, name: 'Wight', team: 1, controller: 'ai', occupant: null, classId: 'wight', deckId: 'enemy_starter', ready: false, added: false }
    ]
  });
});

test('browsing players see rooms appear, fill, start, and close live; seated players get no list', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  const guest = player(runtime, 'Bo').socket;
  const watcher = player(runtime, 'Cy').socket;
  const roomId = createRoom(runtime, host, 'pvp');
  assert.deepEqual(watcher.rooms, [{ roomId, mode: 'pvp', status: 'lobby', hostName: 'Ann', seatsFilled: 1, seatsTotal: 2 }]);
  joinRoom(runtime, guest, roomId);
  assert.deepEqual(watcher.rooms, [{ roomId, mode: 'pvp', status: 'lobby', hostName: 'Ann', seatsFilled: 2, seatsTotal: 2 }]);
  readyAndStart(runtime, host, guest);
  assert.equal(watcher.rooms[0]!.status, 'in_battle');
  host.clear();
  guest.clear();
  runtime.handleMessage(guest, { t: 'leave' });
  runtime.handleMessage(host, { t: 'leave' });
  assert.deepEqual(watcher.rooms, []);
  // Seated, the host got no list for the guest leaving; browsing, it got one for its own leave.
  assert.equal(host.of('room_list').length, 1);
});

test('a display name that never arrived shows as "Player"', () => {
  const { runtime } = lobbyRuntime();
  const { socket } = player(runtime);
  const watcher = player(runtime, 'Bo').socket;
  createRoom(runtime, socket, 'pve');
  assert.deepEqual(socket.room.seats[0]!.occupant, { displayName: 'Player', connected: true });
  assert.equal(watcher.rooms[0]!.hostName, 'Player');
});

// --- seats ---

test('a joiner takes the lowest empty human seat and every seated socket gets the new snapshot', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  const guest = player(runtime, 'Bo').socket;
  const roomId = createRoom(runtime, host, 'coop');
  joinRoom(runtime, guest, roomId);
  assert.equal(guest.room.you, 1);
  assert.equal(guest.room.hostSeat, 0);
  for (const socket of [host, guest]) {
    assert.deepEqual(socket.room.seats.map(seat => seat.occupant?.displayName ?? null), ['Ann', 'Bo', null]);
  }
});

test('a seat held for a disconnected owner counts as occupied', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  const guest = player(runtime, 'Bo').socket;
  const late = player(runtime, 'Cy').socket;
  const roomId = createRoom(runtime, host, 'coop');
  joinRoom(runtime, guest, roomId);
  runtime.disconnect(guest);
  assert.deepEqual(host.room.seats[1]!.occupant, { displayName: 'Bo', connected: false });
  joinRoom(runtime, late, roomId);
  assert.equal(lastError(late), 'that room is full');
  assert.equal(late.of('room_state').length, 0);
});

test('a full room or a room in battle refuses joins and changes nothing', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  const late = player(runtime, 'Cy').socket;
  const roomId = createRoom(runtime, host, 'pve');
  joinRoom(runtime, late, roomId);
  assert.equal(lastError(late), 'that room is full');
  readyAndStart(runtime, host);
  joinRoom(runtime, late, roomId);
  assert.equal(lastError(late), 'that room is in battle');
  joinRoom(runtime, late, 'room-404');
  assert.equal(lastError(late), 'that room no longer exists');
  assert.equal(late.of('room_state').length, 0);
});

test('creating or joining another room releases the current seat first', () => {
  const { runtime } = lobbyRuntime();
  const a = player(runtime, 'Ann').socket;
  const b = player(runtime, 'Bo').socket;
  const first = createRoom(runtime, a, 'coop');
  joinRoom(runtime, b, first);
  const second = createRoom(runtime, b, 'pvp');
  assert.equal(a.room.seats[1]!.occupant, null);
  assert.equal(b.room.roomId, second);
  a.clear();
  joinRoom(runtime, a, second);
  assert.equal(a.room.roomId, second);
  assert.equal(a.room.you, 1);
  // Moving between rooms never passes through browsing.
  assert.equal(a.of('room_list').length, 0);
  // The first room lost its last owner and closed.
  const watcher = player(runtime, 'Cy').socket;
  assert.deepEqual(watcher.rooms.map(room => room.roomId), [second]);
});

test('leave releases the seat at once and returns the socket to browsing', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  const guest = player(runtime, 'Bo').socket;
  const roomId = createRoom(runtime, host, 'coop');
  joinRoom(runtime, guest, roomId);
  runtime.handleMessage(guest, { t: 'leave' });
  assert.equal(host.room.seats[1]!.occupant, null);
  assert.deepEqual(guest.rooms, [{ roomId, mode: 'coop', status: 'lobby', hostName: 'Ann', seatsFilled: 1, seatsTotal: 2 }]);
  runtime.handleMessage(guest, { t: 'leave' });
  assert.equal(lastError(guest), 'you are not seated in a room');
});

test('a released seat resets to its mode class\'s default deck for its next occupant', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  const guest = player(runtime, 'Bo').socket;
  const roomId = createRoom(runtime, host, 'pvp');
  joinRoom(runtime, guest, roomId);
  runtime.handleMessage(guest, { t: 'select_deck', deckId: 'enemy_starter' });
  runtime.handleMessage(guest, { t: 'leave' });
  assert.equal(host.room.seats[1]!.deckId, 'shared_skirmish');
});

// --- host ---

test('when the Host leaves, the role passes to the lowest-numbered seated human', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  const guest = player(runtime, 'Bo').socket;
  const roomId = createRoom(runtime, host, 'coop');
  joinRoom(runtime, guest, roomId);
  runtime.handleMessage(host, { t: 'leave' });
  assert.equal(guest.room.hostSeat, 1);
  // The new Host is refilled around: a rejoining player takes seat 0 but not the crown.
  joinRoom(runtime, host, roomId);
  assert.equal(host.room.you, 0);
  assert.equal(host.room.hostSeat, 1);
});

// --- ready and start ---

test('set_ready is explicit and idempotent; joins, leaves, and host changes keep it', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  const guest = player(runtime, 'Bo').socket;
  const late = player(runtime, 'Cy').socket;
  const roomId = createRoom(runtime, host, 'coop');
  joinRoom(runtime, guest, roomId);
  runtime.handleMessage(guest, { t: 'set_ready', ready: true });
  runtime.handleMessage(guest, { t: 'set_ready', ready: true });
  assert.equal(guest.room.seats[1]!.ready, true);
  runtime.handleMessage(host, { t: 'leave' });
  joinRoom(runtime, late, roomId);
  assert.equal(late.room.seats[1]!.ready, true);
  runtime.handleMessage(guest, { t: 'set_ready', ready: false });
  assert.equal(late.room.seats[1]!.ready, false);
});

test('start is host-only and needs every human seat filled and ready', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  const guest = player(runtime, 'Bo').socket;
  const roomId = createRoom(runtime, host, 'coop');
  runtime.handleMessage(host, { t: 'set_ready', ready: true });
  runtime.handleMessage(host, { t: 'start' });
  assert.equal(lastError(host), 'every human seat must be filled and ready');
  joinRoom(runtime, guest, roomId);
  runtime.handleMessage(host, { t: 'start' });
  assert.equal(lastError(host), 'every human seat must be filled and ready');
  runtime.handleMessage(guest, { t: 'set_ready', ready: true });
  runtime.handleMessage(guest, { t: 'start' });
  assert.equal(lastError(guest), 'only the host can do that');
  assert.equal(host.room.status, 'lobby');
  runtime.handleMessage(host, { t: 'start' });
  assert.equal(host.room.status, 'in_battle');
});

test('start sends every seat the in-battle snapshot, then its own opening update', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  const guest = player(runtime, 'Bo').socket;
  const roomId = createRoom(runtime, host, 'pvp');
  joinRoom(runtime, guest, roomId);
  host.clear();
  guest.clear();
  readyAndStart(runtime, host, guest);
  for (const [you, socket] of [host, guest].entries()) {
    const kinds = socket.sent.map(m => m.t);
    assert.ok(kinds.indexOf('room_state') < kinds.indexOf('update'));
    const update = socket.last('update');
    // Round 1's roll, then its winner opens; both seats are human, so nothing else resolves before the update.
    const view = update.view as { activeIndex: number; initiative: unknown[] };
    assert.equal((view.initiative[0] as { combatantIndex: number }).combatantIndex, view.activeIndex);
    assert.deepEqual(update.events, [
      { type: 'InitiativeRolled', turnNumber: 1, order: view.initiative },
      { type: 'TurnStarted', turnNumber: 1, activeIndex: view.activeIndex }
    ]);
    assert.equal((update.view as { combatants: { hand: unknown }[] }).combatants[you]!.hand !== null, true);
  }
});

test('solo pve goes through the same lobby: create, ready, start', () => {
  const { runtime } = lobbyRuntime();
  const solo = player(runtime, 'Ann').socket;
  createRoom(runtime, solo, 'pve');
  readyAndStart(runtime, solo);
  assert.equal(solo.room.status, 'in_battle');
  assert.equal(solo.of('update').length, 1);
});

test('an AI that wins round-1 initiative and ends the battle on its opening turn returns the room to the lobby', () => {
  const { runtime } = lobbyRuntime({ sessionFor: () => aiOpensForTheWin() });
  const solo = player(runtime, 'Ann').socket;
  createRoom(runtime, solo, 'pve');
  readyAndStart(runtime, solo);
  const kinds = (solo.last('update').events as { type: string }[]).map(event => event.type);
  assert.ok(kinds.includes('BattleEnded'), `opening update: ${kinds.join(', ')}`);
  assert.equal(solo.room.status, 'lobby');
  assert.deepEqual(solo.room.lastResult, { kind: 'won', winnerTeam: 1 });
});

test('every lobby message except leave is refused in battle and changes nothing', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  createRoom(runtime, host, 'pve');
  readyAndStart(runtime, host);
  const snapshots = host.of('room_state').length;
  const other = player(runtime, 'Bo').socket;
  const otherRoom = createRoom(runtime, other, 'coop');
  for (const message of [
    { t: 'create_room', mode: 'pvp' },
    { t: 'join_room', roomId: otherRoom },
    { t: 'select_deck', deckId: 'player_starter' },
    { t: 'set_ai_deck', seat: 1, deckId: 'player_starter' },
    { t: 'set_ready', ready: false },
    { t: 'start' }
  ]) {
    runtime.handleMessage(host, message);
    assert.equal(lastError(host), 'the room is in battle');
  }
  assert.equal(host.of('room_state').length, snapshots);
  assert.equal(host.room.status, 'in_battle');
});

// --- class selection ---

test('seats start as their mode class with its default deck, and snapshots carry the class', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  createRoom(runtime, host, 'coop');
  assert.deepEqual(host.room.seats.map(seat => [seat.classId, seat.deckId]), [['skirmisher', 'coop_skirmish'], ['skirmisher', 'coop_skirmish'], ['wight', 'enemy_starter']]);
});

test('picking a class for your own seat brings its default deck and clears only your ready', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  const guest = player(runtime, 'Bo').socket;
  joinRoom(runtime, guest, createRoom(runtime, host, 'coop'));
  runtime.handleMessage(host, { t: 'set_ready', ready: true });
  runtime.handleMessage(guest, { t: 'select_deck', deckId: 'player_starter' });
  runtime.handleMessage(guest, { t: 'set_ready', ready: true });
  runtime.handleMessage(guest, { t: 'select_class', classId: 'duelist' });
  assert.deepEqual(host.room.seats.slice(0, 2).map(seat => [seat.classId, seat.deckId, seat.ready]), [['skirmisher', 'coop_skirmish', true], ['duelist', 'shared_skirmish', false]]);
});

test('re-picking your current class keeps your deck override and your ready', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  createRoom(runtime, host, 'pve');
  runtime.handleMessage(host, { t: 'select_deck', deckId: 'shared_skirmish' });
  runtime.handleMessage(host, { t: 'set_ready', ready: true });
  const before = host.of('room_state').length;
  runtime.handleMessage(host, { t: 'select_class', classId: 'starter' });
  assert.deepEqual([host.room.seats[0]!.classId, host.room.seats[0]!.deckId, host.room.seats[0]!.ready], ['starter', 'shared_skirmish', true]);
  assert.ok(host.of('room_state').length >= before);
});

test('the Host picks an AI seat\'s class, resetting its deck and clearing nobody\'s ready', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  createRoom(runtime, host, 'pve');
  runtime.handleMessage(host, { t: 'set_ready', ready: true });
  runtime.handleMessage(host, { t: 'set_ai_deck', seat: 1, deckId: 'coop_skirmish' });
  runtime.handleMessage(host, { t: 'set_ai_class', seat: 1, classId: 'wight' });
  assert.deepEqual(host.room.seats.map(seat => [seat.classId, seat.deckId, seat.ready]), [['starter', 'player_starter', true], ['wight', 'enemy_starter', false]]);
  runtime.handleMessage(host, { t: 'add_enemy' });
  runtime.handleMessage(host, { t: 'set_ai_class', seat: 2, classId: 'duelist' });
  assert.deepEqual([host.room.seats[2]!.classId, host.room.seats[2]!.deckId], ['duelist', 'shared_skirmish']);
});

test('only the Host may pick an AI seat\'s class, only for an AI seat, and only a known class', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  const guest = player(runtime, 'Bo').socket;
  joinRoom(runtime, guest, createRoom(runtime, host, 'coop'));
  runtime.handleMessage(guest, { t: 'set_ai_class', seat: 2, classId: 'brute' });
  assert.equal(lastError(guest), 'only the host can do that');
  runtime.handleMessage(host, { t: 'set_ai_class', seat: 1, classId: 'brute' });
  assert.equal(lastError(host), 'only an AI seat can be given a class this way');
  runtime.handleMessage(host, { t: 'set_ai_class', seat: 9, classId: 'brute' });
  assert.equal(lastError(host), 'only an AI seat can be given a class this way');
  runtime.handleMessage(host, { t: 'set_ai_class', seat: 2, classId: 'ghost' });
  assert.equal(lastError(host), 'unknown class: ghost');
  runtime.handleMessage(guest, { t: 'select_class', classId: 'ghost' });
  assert.equal(lastError(guest), 'unknown class: ghost');
  assert.deepEqual(host.room.seats.map(seat => seat.classId), ['skirmisher', 'skirmisher', 'wight']);
});

test('classes and decks outlive a rematch, and a released seat returns to its mode class', () => {
  const { runtime } = lobbyRuntime({ sessionFor: () => oneHitFromVictory() });
  const host = player(runtime, 'Ann').socket;
  const guest = player(runtime, 'Bo').socket;
  joinRoom(runtime, guest, createRoom(runtime, host, 'pvp'));
  runtime.handleMessage(guest, { t: 'select_class', classId: 'brute' });
  runtime.handleMessage(host, { t: 'select_class', classId: 'starter' });
  runtime.handleMessage(host, { t: 'select_deck', deckId: 'coop_skirmish' });
  readyAndStart(runtime, host, guest);
  runtime.handleMessage(host, { t: 'intent', seq: 1, intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 } });
  assert.equal(host.room.status, 'lobby');
  assert.deepEqual(host.room.seats.map(seat => [seat.classId, seat.deckId]), [['starter', 'coop_skirmish'], ['brute', 'enemy_starter']]);
  runtime.handleMessage(guest, { t: 'leave' });
  assert.deepEqual([host.room.seats[1]!.classId, host.room.seats[1]!.deckId], ['duelist', 'shared_skirmish']);
});

// --- deck selection ---

test('a player picks any canonical deck for their own seat, which clears only their ready', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  const guest = player(runtime, 'Bo').socket;
  const roomId = createRoom(runtime, host, 'coop');
  joinRoom(runtime, guest, roomId);
  runtime.handleMessage(host, { t: 'set_ready', ready: true });
  runtime.handleMessage(guest, { t: 'set_ready', ready: true });
  // Any deck, whatever the mode.
  runtime.handleMessage(guest, { t: 'select_deck', deckId: 'enemy_starter' });
  assert.deepEqual(host.room.seats.map(seat => [seat.deckId, seat.ready]), [['coop_skirmish', true], ['enemy_starter', false], ['enemy_starter', false]]);
});

test('an unknown deck id is refused and changes nothing', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  createRoom(runtime, host, 'pve');
  runtime.handleMessage(host, { t: 'set_ready', ready: true });
  runtime.handleMessage(host, { t: 'select_deck', deckId: 'ghost_deck' });
  assert.equal(lastError(host), 'unknown deck: ghost_deck');
  assert.deepEqual([host.room.seats[0]!.deckId, host.room.seats[0]!.ready], ['player_starter', true]);
});

test('the Host overrides an AI seat deck without clearing anyone\'s ready; the override outlives a battle', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  createRoom(runtime, host, 'pve');
  runtime.handleMessage(host, { t: 'set_ready', ready: true });
  runtime.handleMessage(host, { t: 'set_ai_deck', seat: 1, deckId: 'shared_skirmish' });
  assert.deepEqual(host.room.seats.map(seat => [seat.deckId, seat.ready]), [['player_starter', true], ['shared_skirmish', false]]);
  runtime.handleMessage(host, { t: 'start' });
  runtime.handleMessage(host, { t: 'leave' });
  // A fresh room starts from the mode defaults, so the override belonged to that room.
  createRoom(runtime, host, 'pve');
  assert.equal(host.room.seats[1]!.deckId, 'enemy_starter');
});

test('only the Host may override, and only an AI seat', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  const guest = player(runtime, 'Bo').socket;
  const roomId = createRoom(runtime, host, 'coop');
  joinRoom(runtime, guest, roomId);
  runtime.handleMessage(guest, { t: 'set_ai_deck', seat: 2, deckId: 'player_starter' });
  assert.equal(lastError(guest), 'only the host can do that');
  runtime.handleMessage(host, { t: 'set_ai_deck', seat: 1, deckId: 'player_starter' });
  assert.equal(lastError(host), 'only an AI seat can be given a deck this way');
  runtime.handleMessage(host, { t: 'set_ai_deck', seat: 9, deckId: 'player_starter' });
  assert.equal(lastError(host), 'only an AI seat can be given a deck this way');
  assert.deepEqual(host.room.seats.map(seat => seat.deckId), ['coop_skirmish', 'coop_skirmish', 'enemy_starter']);
});

test('each combatant is dealt from its seat\'s selected deck when the battle starts', () => {
  const dealt: (readonly string[])[] = [];
  const { runtime } = lobbyRuntime({
    sessionFor: (specs, seed, cat) => {
      dealt.push(specs.map(spec => spec.deck));
      return createBattleSessionFromSpecs(specs, seed, cat);
    }
  });
  const host = player(runtime, 'Ann').socket;
  createRoom(runtime, host, 'pve');
  runtime.handleMessage(host, { t: 'select_deck', deckId: 'coop_skirmish' });
  runtime.handleMessage(host, { t: 'set_ai_deck', seat: 1, deckId: 'shared_skirmish' });
  readyAndStart(runtime, host);
  assert.deepEqual(dealt, [['coop_skirmish', 'shared_skirmish']]);
  // The dealt battle really holds those decks: hand plus deck count per seat.
  const view = host.last('update').view as { combatants: { handCount: number; deckCount: number }[] };
  assert.equal(view.combatants[0]!.handCount + view.combatants[0]!.deckCount, 7);
  assert.equal(view.combatants[1]!.handCount + view.combatants[1]!.deckCount, 6);
});

test('a room\'s battle plays under the settings\' rules config plus the mode\'s opening', () => {
  const configs: RulesConfig[] = [];
  const { runtime } = lobbyRuntime({
    settings: { ...DEFAULT_SETTINGS, initiativeDie: 6, vulnerablePercentPerStack: 40 },
    sessionFor: (specs, seed, cat, config) => {
      configs.push(config);
      return createBattleSessionFromSpecs(specs, seed, cat, undefined, config);
    }
  });
  const host = player(runtime, 'Ann').socket;
  createRoom(runtime, host, 'pve');
  readyAndStart(runtime, host);
  assert.equal(configs.length, 1);
  assert.equal(configs[0]!.vulnerablePercentPerStack, 40);
  assert.equal(configs[0]!.initiativeDie, 6);
  assert.deepEqual(configs[0]!.opening, { kind: 'teamFirst', team: 0 });
});

// --- added enemies ---

test('battle start flattens each seat\'s class and chosen deck into its combatant', () => {
  const specs: CombatantSpec[][] = [];
  const { runtime } = lobbyRuntime({
    sessionFor: (given, seed, cat) => {
      specs.push([...given]);
      return createBattleSessionFromSpecs(given, seed, cat);
    }
  });
  const host = player(runtime, 'Ann').socket;
  createRoom(runtime, host, 'coop');
  const guest = player(runtime, 'Bo').socket;
  joinRoom(runtime, guest, host.room.roomId);
  runtime.handleMessage(guest, { t: 'select_deck', deckId: 'shared_skirmish' });
  readyAndStart(runtime, host, guest);
  assert.deepEqual(specs[0], [
    { id: 'warden', name: 'Warden', team: 0, controller: 'human', classId: 'skirmisher', maxHp: 35, energy: 3, handDraw: 4, initiativeBonus: 0, deck: 'coop_skirmish' },
    { id: 'pyre', name: 'Pyre', team: 0, controller: 'human', classId: 'skirmisher', maxHp: 35, energy: 3, handDraw: 4, initiativeBonus: 0, deck: 'shared_skirmish' },
    { id: 'wight', name: 'Wight', team: 1, controller: 'ai', classId: 'wight', maxHp: 90, energy: 4, handDraw: 4, initiativeBonus: 0, deck: 'enemy_starter' }
  ]);
});

test('the Host adds enemy seats that play the added-enemy class with its default deck', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  createRoom(runtime, host, 'pve');
  runtime.handleMessage(host, { t: 'set_ai_deck', seat: 1, deckId: 'shared_skirmish' });
  runtime.handleMessage(host, { t: 'add_enemy' });
  runtime.handleMessage(host, { t: 'add_enemy' });
  assert.deepEqual(host.room.seats.slice(1).map(seat => [seat.index, seat.name, seat.team, seat.controller, seat.deckId, seat.added]), [
    [1, 'Enemy', 1, 'ai', 'shared_skirmish', false],
    [2, 'Enemy 2', 1, 'ai', 'enemy_starter', true],
    [3, 'Enemy 3', 1, 'ai', 'enemy_starter', true]
  ]);
  // An added enemy's deck is overridden like any AI seat's.
  runtime.handleMessage(host, { t: 'set_ai_deck', seat: 3, deckId: 'coop_skirmish' });
  assert.equal(host.room.seats[3]!.deckId, 'coop_skirmish');
});

test('added enemies fight in the battle with the added-enemy class\'s stats, and a deck override wins', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  createRoom(runtime, host, 'pve');
  runtime.handleMessage(host, { t: 'add_enemy' });
  runtime.handleMessage(host, { t: 'set_ai_deck', seat: 2, deckId: 'coop_skirmish' });
  readyAndStart(runtime, host);
  const view = host.last('update').view as { combatants: { name: string; team: number; controller: string; classId: string; maxHp: number; handCount: number; deckCount: number }[] };
  assert.deepEqual(view.combatants.map(c => [c.name, c.team, c.controller, c.classId, c.maxHp]), [
    ['Player', 0, 'human', 'starter', 40], ['Enemy', 1, 'ai', 'brute', 40], ['Enemy 2', 1, 'ai', 'minion', 20]
  ]);
  assert.equal(view.combatants[2]!.handCount + view.combatants[2]!.deckCount, 7);
});

test('the Host removes only added enemies, and the enemy team stops at four', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  const guest = player(runtime, 'Bo').socket;
  const roomId = createRoom(runtime, host, 'coop');
  joinRoom(runtime, guest, roomId);
  runtime.handleMessage(guest, { t: 'add_enemy' });
  assert.equal(lastError(guest), 'only the host can do that');
  for (let i = 0; i < 3; i++) runtime.handleMessage(host, { t: 'add_enemy' });
  runtime.handleMessage(host, { t: 'add_enemy' });
  assert.equal(lastError(host), 'the enemy team is full (4 at most)');
  assert.deepEqual(host.room.seats.map(seat => seat.name), ['Warden', 'Pyre', 'Wight', 'Enemy 2', 'Enemy 3', 'Enemy 4']);
  runtime.handleMessage(host, { t: 'remove_enemy', seat: 2 });
  assert.equal(lastError(host), 'only an added enemy can be removed');
  runtime.handleMessage(host, { t: 'remove_enemy', seat: 0 });
  assert.equal(lastError(host), 'only an added enemy can be removed');
  runtime.handleMessage(guest, { t: 'remove_enemy', seat: 3 });
  assert.equal(lastError(guest), 'only the host can do that');
  runtime.handleMessage(host, { t: 'remove_enemy', seat: 4 });
  assert.deepEqual(host.room.seats.map(seat => [seat.index, seat.name]), [[0, 'Warden'], [1, 'Pyre'], [2, 'Wight'], [3, 'Enemy 2'], [4, 'Enemy 4']]);
  // Removal frees a place on the enemy team, and names are never reused.
  runtime.handleMessage(host, { t: 'add_enemy' });
  assert.equal(host.room.seats[5]!.name, 'Enemy 5');
});

test('in pvp an added enemy joins the second team, and none can be added mid-battle', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  const guest = player(runtime, 'Bo').socket;
  const roomId = createRoom(runtime, host, 'pvp');
  joinRoom(runtime, guest, roomId);
  runtime.handleMessage(host, { t: 'add_enemy' });
  readyAndStart(runtime, host, guest);
  runtime.handleMessage(host, { t: 'add_enemy' });
  assert.equal(lastError(host), 'the room is in battle');
  assert.deepEqual(host.room.seats.map(seat => [seat.name, seat.team, seat.controller]), [['North', 0, 'human'], ['South', 1, 'human'], ['Enemy 2', 1, 'ai']]);
});

// --- the session gate and malformed input ---

test('a lobby message from a socket without an active session is refused with no_session', () => {
  const { runtime } = lobbyRuntime();
  const stranger = new FakeSocket();
  runtime.handleMessage(stranger, { t: 'create_room', mode: 'pve' });
  assert.deepEqual(stranger.last('identity_error'), { t: 'identity_error', reason: 'no_session', message: 'establish or resume a session first' });
  const watcher = player(runtime, 'Bo').socket;
  assert.deepEqual(watcher.rooms, []);
});

test('malformed lobby messages get a generic error and mutate nothing', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann').socket;
  createRoom(runtime, host, 'pve');
  const snapshots = host.of('room_state').length;
  runtime.handleMessage(host, { t: 'select_deck', deckId: 'player_starter', seat: 1 });
  runtime.handleMessage(host, { t: 'create_room', mode: 'raid' });
  runtime.handleMessage(host, 'not json at all');
  assert.equal(host.of('error').length, 3);
  assert.equal(host.of('room_state').length, snapshots);
});


test('a pve room opens on the human: no AI turn resolves before their first update', () => {
  for (let seed = 0; seed < 20; seed++) {
    const { runtime } = lobbyRuntime({ seed: () => seed });
    const solo = player(runtime, 'Ann').socket;
    createRoom(runtime, solo, 'pve');
    readyAndStart(runtime, solo);
    const events = solo.last('update').events as { type: string; activeIndex?: number }[];
    assert.deepEqual(events.filter(event => event.type === 'TurnStarted'), [{ type: 'TurnStarted', turnNumber: 1, activeIndex: 0 }], `seed ${seed}`);
  }
});
