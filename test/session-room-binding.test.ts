// Player sessions bound to Room seats, and the battle ending back into the
// lobby. Seat ownership follows the session's playerId: a disconnect holds
// the seat for the grace window, a resume re-seats the new socket, and any
// release mid-battle abandons it. Wire messages only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BattleSession } from '../src/session/battle-session.js';
import type { BattleState, CardDefinition } from '../src/rules/types.js';
import { createRoom, FakeSocket, joinRoom, lobbyRuntime, player, readyAndStart } from './lobby-fixtures.js';

const WINDOW = 5 * 60 * 1000;

/** A pvp battle one attack from over: combatant 1 has 3 hp and combatant 0 holds a lethal attack. */
function oneHitFromVictory(): BattleSession {
  const attack: CardDefinition = { id: 'attack', name: 'Attack', colour: 'red', actionCost: 1, synergyCost: 1, action: [{ kind: 'damage', amount: 6 }] } as CardDefinition;
  const combatant = (i: number, hp: number): BattleState['combatants'][number] => ({
    id: `c${i}`, name: `C${i}`, team: i, controller: 'human', classId: 'test', handDraw: 4, alive: true,
    hp, maxHp: 40, energy: 3, maxEnergy: 3, block: 0,
    deck: ['attack'], hand: ['attack'], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false
  });
  const state: BattleState = {
    phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null,
    synergySlots: [null, null], combatants: [combatant(0, 40), combatant(1, 3)]
  };
  return new BattleSession(state, new Map([['attack', attack]]));
}

function pvpBattle(options: Parameters<typeof lobbyRuntime>[0] = {}) {
  const harness = lobbyRuntime(options);
  const host = player(harness.runtime, 'Ann');
  const guest = player(harness.runtime, 'Bo');
  const roomId = createRoom(harness.runtime, host.socket, 'pvp');
  joinRoom(harness.runtime, guest.socket, roomId);
  readyAndStart(harness.runtime, host.socket, guest.socket);
  return { ...harness, host, guest, roomId };
}

// --- disconnect and resume ---

test('a disconnect in the lobby holds the seat; resume re-seats the new socket with a snapshot', () => {
  const { runtime } = lobbyRuntime();
  const host = player(runtime, 'Ann');
  const guest = player(runtime, 'Bo');
  const roomId = createRoom(runtime, host.socket, 'coop');
  joinRoom(runtime, guest.socket, roomId);
  runtime.handleMessage(guest.socket, { t: 'set_ready', ready: true });
  runtime.disconnect(guest.socket);
  const reloaded = new FakeSocket();
  runtime.handleMessage(reloaded, { t: 'session_resume', credential: guest.credential });
  assert.equal(reloaded.room.you, 1);
  // Seat, deck, and ready survive the drop; everyone sees the seat connected again.
  assert.deepEqual(host.socket.room.seats[1], { index: 1, name: 'Pyre', team: 0, controller: 'human', occupant: { displayName: 'Bo', connected: true }, deckId: 'coop_skirmish', ready: true, added: false });
  assert.equal(reloaded.of('room_list').length, 0);
  assert.equal(reloaded.of('update').length, 0);
});

test('resume during a battle re-seats the socket with the room snapshot and a no-event battle update', () => {
  const { runtime, guest } = pvpBattle();
  runtime.disconnect(guest.socket);
  const reloaded = new FakeSocket();
  runtime.handleMessage(reloaded, { t: 'session_resume', credential: guest.credential });
  const kinds = reloaded.sent.map(m => m.t);
  assert.deepEqual(kinds, ['session_resumed', 'room_state', 'update']);
  assert.equal(reloaded.room.status, 'in_battle');
  assert.deepEqual(reloaded.last('update').events, []);
});

test('resume on a new socket while the old one is open replaces it with close code 4000', () => {
  const { runtime, host } = pvpBattle();
  const second = new FakeSocket();
  runtime.handleMessage(second, { t: 'session_resume', credential: host.credential });
  assert.equal(host.socket.closeCode, 4000);
  runtime.handleMessage(second, { t: 'intent', seq: 1, intent: { kind: 'END_TURN' } });
  assert.equal(second.last('update').ackSeq, 1);
  // The replaced socket no longer plays the seat.
  runtime.handleMessage(host.socket, { t: 'intent', seq: 2, intent: { kind: 'END_TURN' } });
  assert.equal(host.socket.last('error').message, 'you are not seated in a room');
});

test('a disconnected player whose grace window runs out loses the seat', () => {
  const { runtime, clock } = lobbyRuntime();
  const host = player(runtime, 'Ann');
  const guest = player(runtime, 'Bo');
  const roomId = createRoom(runtime, host.socket, 'coop');
  joinRoom(runtime, guest.socket, roomId);
  runtime.disconnect(guest.socket);
  clock.advance(WINDOW - 1);
  assert.notEqual(host.socket.room.seats[1]!.occupant, null);
  clock.advance(1);
  assert.equal(host.socket.room.seats[1]!.occupant, null);
});

// --- battle end and rematch ---

test('a won battle sends the final update, then returns the room to its lobby with seats, decks, and a result', () => {
  const { runtime, host, guest } = pvpBattle({ sessionFor: () => oneHitFromVictory() });
  runtime.handleMessage(guest.socket, { t: 'select_deck', deckId: 'player_starter' });
  host.socket.clear();
  runtime.handleMessage(host.socket, { t: 'intent', seq: 1, intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 } });
  assert.deepEqual(host.socket.sent.map(m => m.t), ['update', 'room_state']);
  assert.ok((host.socket.last('update').events as { type: string }[]).some(e => e.type === 'BattleEnded'));
  const room = host.socket.room;
  assert.equal(room.status, 'lobby');
  assert.deepEqual(room.lastResult, { kind: 'won', winnerTeam: 0 });
  assert.deepEqual(room.seats.map(s => [s.occupant?.displayName, s.ready]), [['Ann', false], ['Bo', false]]);
  // Lobby messages work again: a rematch is a ready and a start away, and start clears the result.
  readyAndStart(runtime, host.socket, guest.socket);
  assert.equal(host.socket.room.status, 'in_battle');
  assert.equal(host.socket.room.lastResult, null);
});

test('a rematch\'s turn timer is not ended early by a timer left over from the previous battle', () => {
  const { runtime, clock, host, guest } = pvpBattle({ sessionFor: () => oneHitFromVictory() });
  clock.advance(30_000);
  runtime.handleMessage(host.socket, { t: 'intent', seq: 1, intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 } });
  readyAndStart(runtime, host.socket, guest.socket);
  const updates = host.socket.of('update').length;
  // The old battle's turn-1 timer fires here; the rematch's turn 1 is only 30 s old.
  clock.advance(30_000);
  assert.equal(host.socket.of('update').length, updates);
  clock.advance(30_000);
  assert.equal(host.socket.of('update').length, updates + 1);
});

// --- abandon ---

test('leaving mid-battle abandons it: the others return to the lobby with no winner', () => {
  const { runtime, host, guest } = pvpBattle();
  runtime.handleMessage(guest.socket, { t: 'leave' });
  const room = host.socket.room;
  assert.equal(room.status, 'lobby');
  assert.deepEqual(room.lastResult, { kind: 'abandoned' });
  assert.equal(room.seats[1]!.occupant, null);
  // The battle is gone: intents are refused.
  runtime.handleMessage(host.socket, { t: 'intent', seq: 1, intent: { kind: 'END_TURN' } });
  assert.equal(host.socket.last('error').message, 'the battle has not started');
});

test('a grace-window expiry mid-battle abandons it too', () => {
  const { runtime, clock, host, guest } = pvpBattle();
  runtime.disconnect(guest.socket);
  assert.equal(host.socket.room.status, 'in_battle');
  // The disconnected player's turns time out meanwhile; the battle only ends when the window does.
  clock.advance(WINDOW);
  assert.equal(host.socket.room.status, 'lobby');
  assert.deepEqual(host.socket.room.lastResult, { kind: 'abandoned' });
});
