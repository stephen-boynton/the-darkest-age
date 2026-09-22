/**
 * Connection diagnostics (LAN playtest ticket 05). The client must
 * distinguish four failure classes with actionable, player-readable
 * messages that never expose sensitive server internals:
 *
 *   1. server-unavailable        — nothing answers at the address at all.
 *   2. http-page-unavailable     — something answers HTTP, but it is not
 *                                  the game server (wrong port/service).
 *   3. ws-endpoint-unavailable   — the game's HTTP page is up, but the
 *                                  WebSocket handshake fails.
 *   4. room-rejected             — transport is fine; the server refused
 *                                  the room join or identity at the
 *                                  application level.
 *
 * All tests use deterministic fixtures: no sleeping, no real network, no
 * real machines.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classifyHttpProbe,
  describeFailure,
  healthUrlFor,
  probeGameHealth,
  type HttpProbeResult
} from '../src/client/connection-diagnostics.js';

test('classifyHttpProbe distinguishes unreachable, non-game HTTP, and ws-candidate', () => {
  assert.equal(classifyHttpProbe({ reachable: false, gameHealth: false }), 'server-unavailable');
  assert.equal(classifyHttpProbe({ reachable: true, gameHealth: false }), 'http-page-unavailable');
  assert.equal(classifyHttpProbe({ reachable: true, gameHealth: true }), 'ws-endpoint-unavailable');
});

test('describeFailure messages are player-readable and name only the address', () => {
  const serverDown = describeFailure('server-unavailable', 'ws://192.168.1.10:8787');
  assert.match(serverDown, /192\.168\.1\.10:8787/);
  assert.match(serverDown, /server is running/i);
  // No stack traces, no bind hosts, no internal endpoint metadata.
  assert.doesNotMatch(serverDown, /credential|token|seed|deck order|bind/i);

  const wrongService = describeFailure('http-page-unavailable', 'http://192.168.1.10:9000');
  assert.match(wrongService, /not running the game/i);
  assert.match(wrongService, /address|port/i);

  const wsDown = describeFailure('ws-endpoint-unavailable', 'ws://192.168.1.10:8787');
  assert.match(wsDown, /multiplayer connection/i);
  assert.match(wsDown, /server/i);

  const rejected = describeFailure('room-rejected', 'room not found');
  assert.match(rejected, /room not found/);
});

test('healthUrlFor maps a ws/wss endpoint onto the HTTP health path', () => {
  assert.equal(healthUrlFor('ws://192.168.1.10:8787'), 'http://192.168.1.10:8787/health');
  assert.equal(healthUrlFor('wss://game.example.com'), 'https://game.example.com/health');
  assert.equal(healthUrlFor('ws://192.168.1.10:8787/room/x'), 'http://192.168.1.10:8787/health');
});

test('probeGameHealth treats any answer from the game health endpoint as game traffic', async () => {
  const ok: HttpProbeResult = await probeGameHealth(async url => {
    assert.equal(url, 'http://192.168.1.10:8787/health');
    return { status: 200, body: JSON.stringify({ service: 'the-darkest-age', ready: true }) };
  }, 'http://192.168.1.10:8787/health');
  assert.deepEqual(ok, { reachable: true, gameHealth: true });

  // A 503 not-ready health body still proves the game server owns the port.
  const notReady: HttpProbeResult = await probeGameHealth(async () => ({
    status: 503,
    body: JSON.stringify({ service: 'the-darkest-age', ready: false, reason: 'runtime not initialized' })
  }), 'http://x/health');
  assert.deepEqual(notReady, { reachable: true, gameHealth: true });

  // A foreign HTTP service on the same port is not the game.
  const foreign: HttpProbeResult = await probeGameHealth(async () => ({
    status: 200,
    body: '<html><body>router admin</body></html>'
  }), 'http://x/health');
  assert.deepEqual(foreign, { reachable: true, gameHealth: false });
});

test('probeGameHealth classifies network and malformed answers as unreachable', async () => {
  const refused: HttpProbeResult = await probeGameHealth(async () => {
    throw new Error('ECONNREFUSED');
  }, 'http://x/health');
  assert.deepEqual(refused, { reachable: false, gameHealth: false });

  const garbage: HttpProbeResult = await probeGameHealth(async () => ({
    status: 200,
    body: 'not json at all'
  }), 'http://x/health');
  assert.deepEqual(garbage, { reachable: true, gameHealth: false });
});