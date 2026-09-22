// Ticket 03: authoritative intent routing — headless socket-like tests.
// External behavior only: what each seat's socket receives on the wire.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RoomRuntime, type RoomSocket } from '../src/server/room-runtime.js';
import { loadContentCatalog } from '../src/content/catalog.js';
import { BattleSession } from '../src/session/battle-session.js';
import type { BattleCatalog } from '../src/session/index.js';
import type { BattleState, CardDefinition, Mode } from '../src/rules/types.js';
import type { ServerMsg } from '../src/net/protocol.js';

const catalog = loadContentCatalog();

class FakeClock {
  private timers = new Map<number, { at: number; fn: () => void }>();
  private elapsed = 0;
  setTimeout(fn: () => void, ms: number): number {
    const id = this.timers.size + 1;
    this.timers.set(id, { at: this.elapsed + ms, fn });
    return id;
  }
  now(): number {
    return this.elapsed;
  }
  advance(ms: number): void {
    this.elapsed += ms;
    // Snapshot: timers armed while running do not fire in the same advance.
    for (const [id, timer] of [...this.timers]) {
      if (timer.at <= this.elapsed) {
        this.timers.delete(id);
        timer.fn();
      }
    }
  }
}

class FakeSocket implements RoomSocket {
  readonly sent: ServerMsg[] = [];
  send(data: string): void {
    this.sent.push(JSON.parse(data) as ServerMsg);
  }
  close(code: number): void {
    this.closedAt = code;
  }
  closedAt: number | null = null;
  of(type: ServerMsg['t']): ServerMsg[] {
    return this.sent.filter(m => m.t === type);
  }
  last(type: ServerMsg['t']): ServerMsg {
    const found = this.of(type);
    assert.ok(found.length > 0, `socket received no ${type} message`);
    return found.at(-1)!;
  }
}

function runtimeWith(clock: FakeClock, sessionFor?: (mode: Mode, seed: number, cat: BattleCatalog) => BattleSession) {
  let counter = 0;
  return new RoomRuntime({
    catalog,
    clock,
    seed: () => 4242,
    token: () => `token-${++counter}-0000000000000000`,
    ...(sessionFor ? { sessionFor } : {})
  });
}

// Ticket 02: joins carry a session credential; room tokens map to the owning
// session's credential so rejoin sockets present the original owner's
// credential, like a real reconnecting client.
const runtimeTokens = new WeakMap<RoomRuntime, Map<string, string>>();
const runtimeSocketCredentials = new WeakMap<RoomRuntime, WeakMap<RoomSocket, string>>();

function establish(runtime: RoomRuntime, socket: FakeSocket): string {
  const existing = runtimeSocketCredentials.get(runtime)?.get(socket);
  if (existing) return existing;
  runtime.handleMessage(socket, { t: 'session_establish' });
  const reply = socket.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>;
  let perSocket = runtimeSocketCredentials.get(runtime);
  if (!perSocket) { perSocket = new WeakMap(); runtimeSocketCredentials.set(runtime, perSocket); }
  perSocket.set(socket, reply.credential);
  return reply.credential;
}

function join(runtime: RoomRuntime, socket: FakeSocket, roomId: string, mode: Mode, token?: string): void {
  let credential = runtimeSocketCredentials.get(runtime)?.get(socket);
  if (!credential) credential = establish(runtime, socket);
  let tokens = runtimeTokens.get(runtime);
  if (!tokens) { tokens = new Map(); runtimeTokens.set(runtime, tokens); }
  const useCredential = token ? (tokens.get(token) ?? credential) : credential;
  // A reconnecting client resumes the owning session (identity socket) before
  // the seat rejoin, so the session is active at the join gate.
  if (token) runtime.handleMessage(socket, { t: 'session_resume', credential: useCredential });
  runtime.handleMessage(socket, { t: 'join', roomId, mode, token, credential: useCredential });
  if (!token) {
    const joined = socket.of('joined').at(-1) as Extract<ServerMsg, { t: 'joined' }> | undefined;
    if (joined) tokens.set(joined.token, credential);
  }
}

function intent(runtime: RoomRuntime, socket: FakeSocket, seq: number, body: unknown): void {
  runtime.handleMessage(socket, { t: 'intent', seq, intent: body });
}

/** The last update message a socket received, narrowed after the test asserts t. */
function lastUpdate(socket: FakeSocket): Extract<ServerMsg, { t: 'update' }> {
  return socket.of('update').at(-1)! as Extract<ServerMsg, { t: 'update' }>;
}

/** A battle session with populated hands, injected through the test-only factory seam. */
function sessionWithHands(hands: string[][], decks: string[][] = [], activeIndex = 0): BattleSession {
  const cardDef = (id: string, extra: Partial<CardDefinition> = {}): CardDefinition =>
    ({ id, name: id, colour: 'red', actionCost: 1, synergyCost: 1, ...extra }) as CardDefinition;
  const cards: CardDefinition[] = [
    cardDef('attack', { action: [{ kind: 'damage', amount: 3 }] }),
    cardDef('scout', { action: [{ kind: 'draw', amount: 2 }] })
  ];
  const combatant = (i: number, team: number): BattleState['combatants'][number] => ({
    id: `c${i}`, name: `C${i}`, team, controller: 'human', alive: true,
    hp: 20, maxHp: 20, energy: 3, maxEnergy: 3, block: 0,
    deck: decks[i] ?? ['ember'], hand: hands[i] ?? [], discard: [], exhaust: [], statuses: {}, defended: false
  });
  const state: BattleState = {
    phase: 'MAIN', turnNumber: 1, activeIndex, rngState: 7, winnerTeam: null,
    synergySlots: [null, null], combatants: [combatant(0, 0), combatant(1, 1)]
  };
  return new BattleSession(state, new Map(cards.map(c => [c.id, c])));
}

// --- Successful play: broadcast, ack, view, validActions ---

test('a valid card play sends the submitter an update with events, view, validActions, and ackSeq; the other seat gets no ack', () => {
  const clock = new FakeClock();
  const runtime = runtimeWith(clock, () => sessionWithHands([['attack', 'defend'], ['defend']], [['ember'], ['ember']]));
  const a = new FakeSocket();
  const b = new FakeSocket();
  join(runtime, a, 'duel', 'pvp');
  join(runtime, b, 'duel', 'pvp');
  const before = a.of('update').length;

  intent(runtime, a, 1, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 });

  const mine = lastUpdate(a);
  assert.equal(mine.t, 'update');
  assert.equal(mine.ackSeq, 1, 'submitter is acknowledged with its sequence number');
  assert.ok(mine.events.length > 0, 'update carries the resulting events');
  const view = mine.view as { activeIndex: number; combatants: Array<{ hand: string[] | null }> };
  assert.equal(view.combatants[0]!.hand!.includes('attack'), false, 'view reflects the played card gone from hand');
  assert.ok(Array.isArray(mine.validActions) && mine.validActions.length > 0, 'own turn keeps validActions');
  assert.ok(typeof mine.turnMsRemaining === 'number', 'human turn carries a timer value');
  assert.ok(mine.turnMsRemaining! > 59000, 'fresh human turn reports ~60s remaining');

  const theirs = lastUpdate(b);
  assert.equal(theirs.t, 'update');
  assert.equal(theirs.ackSeq, null, 'other seats never receive the submitter acknowledgement');
  assert.deepEqual(theirs.events, mine.events, 'same authoritative state change');
  assert.notEqual(theirs, mine);
  assert.equal(a.of('update').length, before + 1);
});

test('validActions are empty for a seat whose turn it is not', () => {
  const clock = new FakeClock();
  const runtime = runtimeWith(clock, () => sessionWithHands([['attack'], ['defend']]));
  const a = new FakeSocket();
  const b = new FakeSocket();
  join(runtime, a, 'duel-va', 'pvp');
  join(runtime, b, 'duel-va', 'pvp');
  intent(runtime, a, 1, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 });
  // A's play leaves the turn with A, so B's copy of the update must carry no actions.
  const turnB = lastUpdate(b) as { view: { activeIndex: number }; validActions: unknown[] };
  assert.equal(turnB.view.activeIndex, 0);
  assert.deepEqual(turnB.validActions, []);
});

// --- Rejections and errors ---

test('out-of-turn and invalid intents send rejected only to the submitter and never mutate the battle', () => {
  const clock = new FakeClock();
  const runtime = runtimeWith(clock, () => sessionWithHands([['attack'], ['defend']]));
  const a = new FakeSocket();
  const b = new FakeSocket();
  join(runtime, a, 'rej', 'pvp');
  join(runtime, b, 'rej', 'pvp');
  const baseline = a.of('update').length;

  intent(runtime, b, 1, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 0 });
  const rejected = b.last('rejected') as { t: 'rejected'; seq: number; reason: string };
  assert.equal(rejected.seq, 1);
  assert.equal(rejected.reason, 'out_of_turn');
  assert.equal(a.of('rejected').length, 0, 'rejection is private');
  assert.equal(a.of('update').length, baseline, 'no broadcast on rejection');

  intent(runtime, a, 2, { kind: 'PLAY_CARD', cardIndex: 99, row: 'action' });
  const bad = a.last('rejected') as { reason: string };
  assert.equal(bad.reason, 'invalid_card_index');
  assert.equal(b.of('update').length, baseline + 0 + 0, 'still no broadcast');
  // The battle is unmutated: the next valid intent still behaves like the first.
  intent(runtime, a, 3, { kind: 'END_TURN' });
  const turnA = lastUpdate(a) as { ackSeq: number };
  assert.equal(turnA.ackSeq, 3, 'earlier rejections did not mutate the battle');
});

test('malformed intents produce a private error and mutate nothing', () => {
  const clock = new FakeClock();
  const runtime = runtimeWith(clock, () => sessionWithHands([['attack'], ['defend']]));
  const a = new FakeSocket();
  join(runtime, a, 'mal', 'pvp');
  join(runtime, new FakeSocket(), 'mal', 'pvp');
  const baseline = a.sent.length;
  const updatesBefore = a.of('update').length;

  runtime.handleMessage(a, { t: 'intent', seq: 1, intent: { kind: 'NUKE_EVERYTHING' } });
  runtime.handleMessage(a, { t: 'intent', seq: 2, intent: { kind: 'PLAY_CARD', cardIndex: 'zero', row: 'action' } });
  runtime.handleMessage(a, { t: 'intent', seq: 3, intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'sideways' } });
  assert.ok(a.of('error').length >= 3, 'malformed intents are errors');
  assert.equal(a.of('update').length, updatesBefore, 'no broadcast on malformed intents');
  assert.equal(a.sent.length - baseline, 3, 'only the errors were sent');

  intent(runtime, a, 4, { kind: 'END_TURN' });
  const turn = lastUpdate(a) as { ackSeq: number };
  assert.equal(turn.ackSeq, 4, 'battle untouched by the malformed attempts');
});

test('duplicated and non-monotonic sequence numbers are rejected privately and never mutate the battle', () => {
  const clock = new FakeClock();
  const runtime = runtimeWith(clock, () => sessionWithHands([['attack'], ['defend']]));
  const a = new FakeSocket();
  const b = new FakeSocket();
  join(runtime, a, 'seq-room', 'pvp');
  join(runtime, b, 'seq-room', 'pvp');

  intent(runtime, a, 5, { kind: 'END_TURN' });
  assert.equal((lastUpdate(a) as { ackSeq: number }).ackSeq, 5);

  intent(runtime, a, 5, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' });
  assert.ok(a.of('error').length >= 1, 'duplicate seq is a private error');
  intent(runtime, a, 2, { kind: 'END_TURN' });
  assert.ok(a.of('error').length >= 2, 'non-monotonic seq is a private error');
  const lastError = a.last('error') as { message: string };
  assert.ok(lastError.message.length > 0);

  intent(runtime, b, 1, { kind: 'END_TURN' });
  intent(runtime, a, 6, { kind: 'END_TURN' });
  assert.equal((lastUpdate(a) as { ackSeq: number }).ackSeq, 6, 'a higher seq is accepted again');
});

test('oversized inbound messages get a private error and mutate nothing', () => {
  const clock = new FakeClock();
  const runtime = runtimeWith(clock, () => sessionWithHands([['attack'], ['defend']]));
  const a = new FakeSocket();
  join(runtime, a, 'big-room', 'pvp');
  join(runtime, new FakeSocket(), 'big-room', 'pvp');
  const baseline = a.sent.length;

  runtime.handleMessage(a, `x`.repeat(4097));
  assert.ok(a.last('error').t === 'error');
  assert.equal(a.sent.length, baseline + 1, 'nothing else was broadcast');
  intent(runtime, a, 1, { kind: 'END_TURN' });
  assert.equal((lastUpdate(a) as { ackSeq: number }).ackSeq, 1, 'battle still healthy');
});

test('an intent from a socket with no seat, or before the battle starts, is a private error', () => {
  const clock = new FakeClock();
  const runtime = runtimeWith(clock);
  const stranger = new FakeSocket();
  intent(runtime, stranger, 1, { kind: 'END_TURN' });
  assert.ok(stranger.last('error').t === 'error');

  const waiting = new FakeSocket();
  join(runtime, waiting, 'coop-only', 'coop');
  intent(runtime, waiting, 1, { kind: 'END_TURN' });
  assert.ok(waiting.last('error').t === 'error', 'no battle yet');
  assert.equal(waiting.of('rejected').length, 0);
});

// --- Hidden information ---

test('draw events reveal card ids only to the drawing seat; others see the count with ids redacted', () => {
  const clock = new FakeClock();
  const runtime = runtimeWith(clock, () => sessionWithHands([['scout'], ['defend']], [['ember', 'attack', 'defend'], ['ember']]));
  const a = new FakeSocket();
  const b = new FakeSocket();
  join(runtime, a, 'draw-room', 'pvp');
  join(runtime, b, 'draw-room', 'pvp');

  intent(runtime, a, 1, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action' });

  const mine = lastUpdate(a);
  const drawnMine = mine.events.filter(e => (e as { type: string }).type === 'CardsDrawn') as Array<{ cardIds: string[] | null; count: number }>;
  assert.ok(drawnMine.length > 0, 'the draw event reached the drawing seat');
  assert.ok(drawnMine.every(e => e.cardIds !== null && e.cardIds.length === e.count), 'drawer keeps ids');

  const theirs = lastUpdate(b);
  const drawnTheirs = theirs.events.filter(e => (e as { type: string }).type === 'CardsDrawn') as Array<{ cardIds: string[] | null; count: number }>;
  assert.ok(drawnTheirs.length > 0);
  assert.ok(drawnTheirs.every(e => e.cardIds === null), 'other seats see redacted ids');
  assert.ok(drawnTheirs.every(e => e.count === drawnMine[0]!.count), 'count preserved');
});

test('no server message ever exposes the seed, deck order, or rng state', () => {
  const clock = new FakeClock();
  const runtime = runtimeWith(clock, () => sessionWithHands([['attack'], ['defend']]));
  const a = new FakeSocket();
  const b = new FakeSocket();
  join(runtime, a, 'leak-room', 'pvp');
  join(runtime, b, 'leak-room', 'pvp');
  intent(runtime, a, 1, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 });
  intent(runtime, a, 2, { kind: 'END_TURN' });
  for (const socket of [a, b]) {
    for (const message of socket.sent) {
      const json = JSON.stringify(message);
      assert.ok(!json.includes('4242'), 'no seed value');
      assert.ok(!json.includes('"rngState"'), 'no rng state');
      assert.ok(!json.includes('"deck":['), 'no deck order');
    }
  }
});

// --- AI advancement ---

test('after END_TURN the AI turn resolves synchronously in the same broadcast, returning control to the human', () => {
  const clock = new FakeClock();
  const runtime = runtimeWith(clock);
  const a = new FakeSocket();
  join(runtime, a, 'ai-room', 'pve');
  const before = a.of('update').length;

  intent(runtime, a, 1, { kind: 'END_TURN' });

  const update = lastUpdate(a);
  assert.equal(a.of('update').length, before + 1, 'one update for the whole authoritative mutation');
  const view = update.view as { turnNumber: number; activeIndex: number; combatants: Array<{ controller: string }> };
  assert.equal(view.turnNumber, 2, 'AI played inside the same mutation');
  assert.equal(view.activeIndex, 0, 'control returned to the human');
  assert.equal(a.of('rejected').length, 0, 'no rejection noise');
  assert.equal(update.ackSeq, 1);
});

// --- Turn timer ---

test('a human turn ends automatically after 60 seconds, and playing cards does not reset the timer', () => {
  const clock = new FakeClock();
  const runtime = runtimeWith(clock);
  const a = new FakeSocket();
  join(runtime, a, 'timer-room', 'pve');
  const baseline = a.of('update').length;

  clock.advance(30000);
  assert.equal(a.of('update').length, baseline, 'nothing expires at 30s');

  intent(runtime, a, 1, { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 });
  const played = a.of('update').length;
  const rejectionsBefore = a.of('rejected').length;

  clock.advance(30000);
  const expired = lastUpdate(a);
  assert.ok(a.of('update').length > played, 'timer expired despite the card play: not reset by intents');
  const view = expired.view as { turnNumber: number; activeIndex: number };
  assert.equal(view.turnNumber, 2, 'END_TURN was submitted for the active seat');
  assert.equal(view.activeIndex, 0, 'AI resolved and control returned');
  assert.equal(a.of('rejected').length, rejectionsBefore, 'no rejection noise from the server-driven end turn');
});

test('the timer is keyed to the turn number and active seat: the next turn gets a fresh timer', () => {
  const clock = new FakeClock();
  const runtime = runtimeWith(clock);
  const a = new FakeSocket();
  join(runtime, a, 'timer-key-room', 'pve');

  clock.advance(60000);
  assert.equal((lastUpdate(a).view as { turnNumber: number }).turnNumber, 2);
  const afterFirst = a.of('update').length;

  clock.advance(59000);
  assert.equal(a.of('update').length, afterFirst, 'next turn is not expired early');

  clock.advance(1000);
  assert.equal((lastUpdate(a).view as { turnNumber: number }).turnNumber, 3, 'second turn expired on its own schedule');
});

test('a reconnecting seat snapshots the state after a timer expiry it missed', () => {
  const clock = new FakeClock();
  const runtime = runtimeWith(clock);
  const a = new FakeSocket();
  join(runtime, a, 'race-room', 'pve');
  const { token } = a.last('joined') as { t: 'joined'; token: string };

  runtime.disconnect(a);
  clock.advance(60000);
  const reconnected = new FakeSocket();
  join(runtime, reconnected, 'race-room', 'pve', token);
  const snapshot = lastUpdate(reconnected);
  assert.equal((snapshot.view as { turnNumber: number }).turnNumber, 2, 'expiry applied while away');
  assert.equal(snapshot.events.length, 0, 'snapshot replays no events');
  assert.equal(typeof snapshot.turnMsRemaining, 'number', 'fresh timer is visible on reconnect');
});

test('timer expiry during an active turn applies END_TURN without a live socket and reconnect races serialize', () => {
  const clock = new FakeClock();
  const runtime = runtimeWith(clock);
  const a = new FakeSocket();
  join(runtime, a, 'away-room', 'pve');
  const { token } = a.last('joined') as { t: 'joined'; token: string };
  runtime.disconnect(a);
  clock.advance(30000);
  const b = new FakeSocket();
  join(runtime, b, 'away-room', 'pve', token);
  clock.advance(30000);
  const turn2 = lastUpdate(b);
  assert.equal((turn2.view as { turnNumber: number }).turnNumber, 2, 'timer expiry applied to the live seat');
  assert.equal(b.of('rejected').length, 0);
});

// Full-suite guard: the real content catalog still plays through intent routing.
test('the real pve catalog accepts an end-turn intent through the same routing path', () => {
  const clock = new FakeClock();
  const runtime = runtimeWith(clock);
  const a = new FakeSocket();
  join(runtime, a, 'real-room', 'pve');
  intent(runtime, a, 1, { kind: 'END_TURN' });
  const update = lastUpdate(a);
  assert.equal(update.ackSeq, 1);
  assert.equal((update.view as { turnNumber: number }).turnNumber, 2);
});
