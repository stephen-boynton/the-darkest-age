import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import {
  buildHealthResponse,
  isHealthRequest,
  type HealthState
} from '../src/server/health.js';
import { resolveEndpointConfig, type EndpointConfig } from '../src/server/endpoint-config.js';

function endpoint(): EndpointConfig {
  return resolveEndpointConfig({ TDA_BIND_HOST: '192.168.1.10', TDA_PORT: '8787' });
}

function parse(body: string): Record<string, unknown> {
  return JSON.parse(body) as Record<string, unknown>;
}

const FORBIDDEN_SUBSTRINGS = ['room', 'session', 'credential', 'token', 'battle', 'seed', 'deck', 'player', 'identity', 'password', 'secret'];

function assertSafeFields(payload: Record<string, unknown>): void {
  const serialized = JSON.stringify(payload).toLowerCase();
  for (const word of FORBIDDEN_SUBSTRINGS) {
    assert.ok(!serialized.includes(word), `payload must not contain "${word}": ${serialized}`);
  }
}

describe('health/readiness endpoint seam', () => {
  describe('request routing', () => {
    it('recognizes documented health paths for GET and HEAD', () => {
      for (const path of ['/health', '/healthz']) {
        assert.equal(isHealthRequest('GET', path), true);
        assert.equal(isHealthRequest('HEAD', path), true);
        assert.equal(isHealthRequest('GET', `${path}?probe=1`), true);
      }
    });

    it('rejects other paths, methods, and non-health requests', () => {
      assert.equal(isHealthRequest('GET', '/'), false);
      assert.equal(isHealthRequest('GET', '/ws'), false);
      assert.equal(isHealthRequest('GET', '/health/extra'), false);
      assert.equal(isHealthRequest('POST', '/health'), false);
      assert.equal(isHealthRequest('PUT', '/healthz'), false);
    });
  });

  describe('ready response', () => {
    it('reports ready with a stable documented shape and 200', () => {
      const state: HealthState = { ready: true, endpoint: endpoint() };
      const response = buildHealthResponse(state);

      assert.equal(response.status, 200);
      assert.equal(response.contentType, 'application/json; charset=utf-8');

      const payload = parse(response.body);
      assert.deepEqual(payload, {
        service: 'the-darkest-age',
        ready: true,
        endpoint: {
          bindHost: '192.168.1.10',
          bindScope: 'lan',
          port: 8787,
          protocol: 'http',
          browserOrigin: 'http://192.168.1.10:8787',
          wsUrl: 'ws://192.168.1.10:8787/ws',
          wsPath: '/ws'
        }
      });
      assertSafeFields(payload);
    });

    it('never exposes room, session, credential, ownership, or battle data', () => {
      const response = buildHealthResponse({ ready: true, endpoint: resolveEndpointConfig({}) });
      assertSafeFields(parse(response.body));
    });
  });

  describe('not-ready response', () => {
    it('reports not-ready with a reason and HTTP 503', () => {
      const state: HealthState = { ready: false, endpoint: endpoint(), reason: 'runtime not initialized' };
      const response = buildHealthResponse(state);

      assert.equal(response.status, 503);
      assert.equal(response.contentType, 'application/json; charset=utf-8');

      const payload = parse(response.body);
      assert.equal(payload['service'], 'the-darkest-age');
      assert.equal(payload['ready'], false);
      assert.equal(payload['reason'], 'runtime not initialized');
      assert.ok(payload['endpoint'], 'effective contract metadata is still reported when available');
      assertSafeFields(payload);
    });

    it('reports not-ready without endpoint metadata when configuration itself failed', () => {
      const state: HealthState = { ready: false, reason: 'configuration invalid' };
      const response = buildHealthResponse(state);

      assert.equal(response.status, 503);
      const payload = parse(response.body);
      assert.equal(payload['ready'], false);
      assert.equal(payload['reason'], 'configuration invalid');
      assert.ok(!('endpoint' in payload), 'no endpoint metadata when the contract never resolved');
      assertSafeFields(payload);
    });

    it('always answers GET /health with JSON even when not ready, so probes never hang or get HTML errors', () => {
      const state: HealthState = { ready: false, reason: 'runtime not initialized' };
      const response = buildHealthResponse(state);
      assert.equal(response.status, 503);
      assert.match(response.contentType, /^application\/json/);
      assert.doesNotThrow(() => parse(response.body));
    });
  });
});
