// Ticket 04: parseClientMsg allow-lists top-level fields uniformly across
// all ClientMsg variants, not just session_establish/session_resume.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseClientMsg } from '../src/net/protocol.js';

test('parseClientMsg rejects intent messages with an unrecognized field', () => {
  assert.throws(() => parseClientMsg({ t: 'intent', seq: 1, intent: { kind: 'END_TURN' }, extra: true }));
});

test('parseClientMsg accepts well-formed intent messages with only allowed fields', () => {
  const msg = parseClientMsg({ t: 'intent', seq: 1, intent: { kind: 'END_TURN' } });
  assert.deepEqual(msg, { t: 'intent', seq: 1, intent: { kind: 'END_TURN' } });
});

test('the retired join message is no longer accepted', () => {
  assert.throws(() => parseClientMsg({ t: 'join', roomId: 'abc', mode: 'pve' }));
});

test('parseClientMsg accepts every well-formed lobby message', () => {
  const messages = [
    { t: 'create_room', mode: 'coop' },
    { t: 'join_room', roomId: 'room-1' },
    { t: 'leave' },
    { t: 'select_deck', deckId: 'shared_skirmish' },
    { t: 'set_ai_deck', seat: 2, deckId: 'enemy_starter' },
    { t: 'select_class', classId: 'spider_queen' },
    { t: 'set_ai_class', seat: 2, classId: 'baby-spider' },
    { t: 'add_enemy' },
    { t: 'remove_enemy', seat: 3 },
    { t: 'set_ready', ready: true },
    { t: 'set_ready', ready: false },
    { t: 'start' }
  ];
  for (const message of messages) assert.deepEqual(parseClientMsg(message), message);
});

test('lobby messages with an unrecognized field are rejected', () => {
  const messages = [
    { t: 'create_room', mode: 'pve', name: 'mine' },
    { t: 'join_room', roomId: 'room-1', seat: 0 },
    { t: 'leave', roomId: 'room-1' },
    { t: 'select_deck', deckId: 'x', seat: 1 },
    { t: 'set_ai_deck', seat: 1, deckId: 'x', credential: 'c' },
    { t: 'select_class', classId: 'x', deckId: 'y' },
    { t: 'set_ai_class', seat: 1, classId: 'x', deckId: 'y' },
    { t: 'add_enemy', deckId: 'x' },
    { t: 'remove_enemy', seat: 3, team: 1 },
    { t: 'set_ready', ready: true, seat: 0 },
    { t: 'start', mode: 'pve' }
  ];
  for (const message of messages) assert.throws(() => parseClientMsg(message), Error, JSON.stringify(message));
});

test('lobby messages with malformed fields are rejected', () => {
  const messages = [
    { t: 'create_room' },
    { t: 'create_room', mode: 'raid' },
    { t: 'join_room' },
    { t: 'join_room', roomId: 'has spaces' },
    { t: 'join_room', roomId: 'x'.repeat(33) },
    { t: 'select_deck' },
    { t: 'select_deck', deckId: '' },
    { t: 'select_deck', deckId: 'bad/id' },
    { t: 'set_ai_deck', seat: 1.5, deckId: 'x' },
    { t: 'set_ai_deck', seat: -1, deckId: 'x' },
    { t: 'set_ai_deck', seat: 1 },
    { t: 'select_class' },
    { t: 'select_class', classId: '' },
    { t: 'select_class', classId: 'bad/id' },
    { t: 'select_class', classId: 'x'.repeat(65) },
    { t: 'set_ai_class', seat: 1.5, classId: 'x' },
    { t: 'set_ai_class', seat: -1, classId: 'x' },
    { t: 'set_ai_class', seat: 1 },
    { t: 'remove_enemy' },
    { t: 'remove_enemy', seat: -1 },
    { t: 'remove_enemy', seat: '3' },
    { t: 'set_ready' },
    { t: 'set_ready', ready: 'yes' }
  ];
  for (const message of messages) assert.throws(() => parseClientMsg(message), Error, JSON.stringify(message));
});
