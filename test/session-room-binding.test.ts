// Ticket 02: player sessions bound to Room ownership — headless socket-like
// tests at the public runtime boundary. Room entry and seat-affecting
// operations require a validated session; seat ownership is bound to the
// session's playerId; reconnect rebinds the session to its existing seat and
// replaces the old socket instead of creating a second binding or seat.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RoomRuntime, type RoomSocket } from '../src/server/room-runtime.js';
import { loadContentCatalog } from '../src/content/catalog.js';
import type { ServerMsg } from '../src/net/protocol.js';

const catalog = loadContentCatalog();

class FakeClock {
  private next = 0;
  private timers = new Map<number, { at: number; fn: () => void }>();
  setTimeout(fn: () => void, ms: number): number {
    const id = ++this.next;
    this.timers.set(id, { at: ms, fn });
    return id;
  }
  now(): number {
    return 0;
  }
}

class FakeSocket implements RoomSocket {
  readonly sent: ServerMsg[] = [];
  closeCode: number | null = null;
  closed = false;
  send(data: string): void {
    this.sent.push(JSON.parse(data) as ServerMsg);
  }
  close(code: number): void {
    this.closed = true;
    this.closeCode = code;
  }
  of(type: ServerMsg['t']): ServerMsg[] {
    return this.sent.filter(m => m.t === type);
  }
  last(type: ServerMsg['t']): ServerMsg {
    const found = this.of(type);
    assert.ok(found.length > 0, `socket received no ${type} message`);
    return found.at(-1)!;
  }
}

function runtime(clock: FakeClock): RoomRuntime {
  let counter = 0;
  return new RoomRuntime({
    catalog,
    clock,
    seed: () => 1000 + ++counter,
    token: () => `token-${++counter}-0000000000000000`
  });
}

/** Establishes a session and returns its opaque credential. */
function establish(rt: RoomRuntime, socket: FakeSocket): string {
  rt.handleMessage(socket, { t: 'session_establish' });
  const reply = socket.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>;
  return reply.credential;
}

function join(rt: RoomRuntime, socket: FakeSocket, roomId: string, mode: 'pve' | 'coop' | 'pvp', token?: string, credential?: string): void {
  rt.handleMessage(socket, { t: 'join', roomId, mode, token, credential });
}

function assertType<T extends ServerMsg>(message: ServerMsg, t: T['t']): T {
  assert.equal(message.t, t);
  return message as T;
}

// --- Room entry requires a validated session ---

test('a join without a session credential is rejected before any room mutation', () => {
  const rt = runtime(new FakeClock());
  const socket = new FakeSocket();
  join(rt, socket, 'gate-room', 'pve');
  const error = assertType<Extract<ServerMsg, { t: 'identity_error' }>>(socket.last('identity_error'), 'identity_error');
  assert.equal(error.reason, 'no_session');
  assert.equal(socket.of('joined').length, 0);

  // Nothing was mutated: the first valid join still gets seat 0 of a fresh room.
  const credential = establish(rt, socket);
  join(rt, socket, 'gate-room', 'pve', undefined, credential);
  assert.equal(assertType<Extract<ServerMsg, { t: 'joined' }>>(socket.last('joined'), 'joined').you, 0);
});

test('a join with an unknown credential is rejected with an identity error', () => {
  const rt = runtime(new FakeClock());
  const socket = new FakeSocket();
  establish(rt, socket);
  join(rt, socket, 'unknown-cred', 'pve', undefined, 'not-a-real-credential-000000');
  const error = assertType<Extract<ServerMsg, { t: 'identity_error' }>>(socket.last('identity_error'), 'identity_error');
  assert.equal(error.reason, 'invalid_credential');
  assert.equal(socket.of('joined').length, 0);
});

test('a malformed credential shape is rejected without creating a room', () => {
  const rt = runtime(new FakeClock());
  const socket = new FakeSocket();
  join(rt, socket, 'bad-shape', 'pve', undefined, '../../etc/passwd');
  const error = assertType<Extract<ServerMsg, { t: 'identity_error' }>>(socket.last('identity_error'), 'identity_error');
  assert.equal(error.reason, 'invalid_message');
  // No room was created by the rejected attempt.
  const credential = establish(rt, socket);
  join(rt, socket, 'bad-shape', 'pve', undefined, credential);
  assert.equal(assertType<Extract<ServerMsg, { t: 'joined' }>>(socket.last('joined'), 'joined').you, 0);
});

// --- Seat ownership bound to the session ---

test('a session credential cannot claim another player\'s room seat', () => {
  const rt = runtime(new FakeClock());
  const alice = new FakeSocket();
  const aliceCredential = establish(rt, alice);
  join(rt, alice, 'claim-room', 'pve', undefined, aliceCredential);
  const aliceJoined = assertType<Extract<ServerMsg, { t: 'joined' }>>(alice.last('joined'), 'joined');
  rt.disconnect(alice);

  // Mallory holds a valid session of her own but Alice's leaked reconnect token.
  const mallory = new FakeSocket();
  const malloryCredential = establish(rt, mallory);
  join(rt, mallory, 'claim-room', 'pve', aliceJoined.token, malloryCredential);
  assert.ok(mallory.last('error').t === 'error');
  assert.equal(mallory.of('joined').length + mallory.of('update').length, 0, 'rejected attempt reveals no protected state');

  // Alice's seat is untouched: she resumes her disconnected session, then
  // reconnects with her own credential.
  const aliceAgain = new FakeSocket();
  rt.handleMessage(aliceAgain, { t: 'session_resume', credential: aliceCredential });
  join(rt, aliceAgain, 'claim-room', 'pve', aliceJoined.token, aliceCredential);
  assert.equal(assertType<Extract<ServerMsg, { t: 'joined' }>>(aliceAgain.last('joined'), 'joined').you, aliceJoined.you);
});

test('a started room still refuses tokenless joins even with a valid session', () => {
  const rt = runtime(new FakeClock());
  const a = new FakeSocket();
  join(rt, a, 'started-room', 'pve', undefined, establish(rt, a));
  assert.ok(a.last('update').t === 'update');

  const stranger = new FakeSocket();
  join(rt, stranger, 'started-room', 'pve', undefined, establish(rt, stranger));
  assert.ok(stranger.last('error').t === 'error');
  assert.equal(stranger.of('joined').length, 0);
});

test('a disconnected session must resume before it can rejoin or claim a seat', () => {
  const rt = runtime(new FakeClock());
  const first = new FakeSocket();
  const credential = establish(rt, first);
  join(rt, first, 'resume-gate', 'pve', undefined, credential);
  const joined = assertType<Extract<ServerMsg, { t: 'joined' }>>(first.last('joined'), 'joined');
  rt.disconnect(first);

  // The disconnected session cannot claim a fresh seat in a new room, and
  // cannot rejoin, without the sanctioned resume path.
  const bypass = new FakeSocket();
  join(rt, bypass, 'other-room', 'pve', undefined, credential);
  const freshJoin = assertType<Extract<ServerMsg, { t: 'identity_error' }>>(bypass.last('identity_error'), 'identity_error');
  assert.equal(freshJoin.reason, 'no_session');

  const rejoin = new FakeSocket();
  join(rt, rejoin, 'resume-gate', 'pve', joined.token, credential);
  const gate = assertType<Extract<ServerMsg, { t: 'identity_error' }>>(rejoin.last('identity_error'), 'identity_error');
  assert.equal(gate.reason, 'no_session');
  assert.equal(rejoin.of('joined').length, 0);

  // After resume the same credential rebinds the same seat.
  rt.handleMessage(rejoin, { t: 'session_resume', credential });
  join(rt, rejoin, 'resume-gate', 'pve', joined.token, credential);
  assert.equal(assertType<Extract<ServerMsg, { t: 'joined' }>>(rejoin.last('joined'), 'joined').you, joined.you);
});

// --- Reconnect restores the same authoritative view ---

test('disconnect, resume, and rejoin restore the same per-seat snapshot and permitted actions', () => {
  const rt = runtime(new FakeClock());
  const first = new FakeSocket();
  const credential = establish(rt, first);
  join(rt, first, 'restore-room', 'pve', undefined, credential);
  const updateBefore = assertType<Extract<ServerMsg, { t: 'update' }>>(first.last('update'), 'update');

  rt.disconnect(first);
  const again = new FakeSocket();
  rt.handleMessage(again, { t: 'session_resume', credential });
  join(rt, again, 'restore-room', 'pve',
    (first.last('joined') as Extract<ServerMsg, { t: 'joined' }>).token, credential);
  const snapshot = assertType<Extract<ServerMsg, { t: 'update' }>>(again.last('update'), 'update');
  assert.deepEqual(snapshot.view, updateBefore.view, 'same authoritative view restored');
  assert.deepEqual(snapshot.validActions, updateBefore.validActions,
    'the same permitted actions are restored');

  // And the restored seat still acts through the same battle.
  rt.handleMessage(again, { t: 'intent', seq: 1, intent: { kind: 'END_TURN' } });
  assert.ok(again.last('update').t === 'update');
});

// --- Reconnect rebinds the session to its existing seat ---

test('reconnect rebinds the session to the same seat and replaces the old socket', () => {
  const rt = runtime(new FakeClock());
  const first = new FakeSocket();
  const credential = establish(rt, first);
  join(rt, first, 'rebind-room', 'pve', undefined, credential);
  const joined = assertType<Extract<ServerMsg, { t: 'joined' }>>(first.last('joined'), 'joined');
  const viewBefore = assertType<Extract<ServerMsg, { t: 'update' }>>(first.last('update'), 'update').view;

  // The stale socket is still open when the same session reconnects.
  const second = new FakeSocket();
  establish(rt, second);
  rt.handleMessage(second, { t: 'session_resume', credential });
  assert.ok(second.last('session_resumed').t === 'session_resumed');
  join(rt, second, 'rebind-room', 'pve', joined.token, credential);

  assert.equal(first.closeCode, 4000, 'old socket replaced, not duplicated');
  assert.equal(assertType<Extract<ServerMsg, { t: 'joined' }>>(second.last('joined'), 'joined').you, joined.you, 'same seat');
  const snapshot = assertType<Extract<ServerMsg, { t: 'update' }>>(second.last('update'), 'update');
  assert.deepEqual(snapshot.view, viewBefore, 'same authoritative view restored');
  assert.equal(snapshot.events.length, 0, 'reconnect snapshot replays no events');

  // The replaced socket lost its seat binding: it cannot act.
  rt.handleMessage(first, { t: 'intent', seq: 1, intent: { kind: 'END_TURN' } });
  assert.equal(first.of('rejected').length, 0);
  assert.ok(first.last('error').t === 'error');

  // No second seat exists: the new socket acts through the same battle.
  rt.handleMessage(second, { t: 'intent', seq: 1, intent: { kind: 'END_TURN' } });
  assert.ok(second.last('update').t === 'update');
});

test('resume alone does not steal a live seat socket; rejoin performs the replacement', () => {
  const rt = runtime(new FakeClock());
  const seated = new FakeSocket();
  const credential = establish(rt, seated);
  join(rt, seated, 'live-seat', 'pve', undefined, credential);
  const joined = assertType<Extract<ServerMsg, { t: 'joined' }>>(seated.last('joined'), 'joined');

  const other = new FakeSocket();
  rt.handleMessage(other, { t: 'session_resume', credential });
  assert.equal(seated.closeCode, null, 'a bare resume never closes the seated socket');
  assert.equal(seated.of('identity_error').length, 0);

  // Rejoining from the resumed socket is the explicit replacement path.
  join(rt, other, 'live-seat', 'pve', joined.token, credential);
  assert.equal(seated.closeCode, 4000);
  assert.equal(assertType<Extract<ServerMsg, { t: 'joined' }>>(other.last('joined'), 'joined').you, joined.you);
});

test('rejoin with a valid token but an expired credential is rejected', () => {
  const rt = runtime(new FakeClock());
  const first = new FakeSocket();
  join(rt, first, 'expire-room', 'pve', undefined, establish(rt, first));
  const joined = assertType<Extract<ServerMsg, { t: 'joined' }>>(first.last('joined'), 'joined');
  rt.disconnect(first);

  const again = new FakeSocket();
  join(rt, again, 'expire-room', 'pve', joined.token, 'not-a-real-credential-000000');
  const error = assertType<Extract<ServerMsg, { t: 'identity_error' }>>(again.last('identity_error'), 'identity_error');
  assert.equal(error.reason, 'invalid_credential');
  assert.equal(again.of('joined').length, 0);
});
