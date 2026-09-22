// Ticket 04: parseClientMsg allow-lists top-level fields uniformly across
// all ClientMsg variants, not just session_establish/session_resume.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseClientMsg } from '../src/net/protocol.js';

test('parseClientMsg rejects join messages with an unrecognized field', () => {
  assert.throws(() => parseClientMsg({ t: 'join', roomId: 'abc', mode: 'pve', extra: true }));
});

test('parseClientMsg accepts well-formed join messages with only allowed fields', () => {
  const msg = parseClientMsg({ t: 'join', roomId: 'abc', mode: 'pve', token: 'tok', credential: 'cred' });
  assert.deepEqual(msg, { t: 'join', roomId: 'abc', mode: 'pve', token: 'tok', credential: 'cred' });
  const minimal = parseClientMsg({ t: 'join', roomId: 'abc', mode: 'pve' });
  assert.deepEqual(minimal, { t: 'join', roomId: 'abc', mode: 'pve' });
});

test('parseClientMsg rejects intent messages with an unrecognized field', () => {
  assert.throws(() => parseClientMsg({ t: 'intent', seq: 1, intent: { kind: 'END_TURN' }, extra: true }));
});

test('parseClientMsg accepts well-formed intent messages with only allowed fields', () => {
  const msg = parseClientMsg({ t: 'intent', seq: 1, intent: { kind: 'END_TURN' } });
  assert.deepEqual(msg, { t: 'intent', seq: 1, intent: { kind: 'END_TURN' } });
});
