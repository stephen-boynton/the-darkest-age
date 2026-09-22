import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { EndpointConfigError, resolveEndpointConfig, type EndpointConfig } from '../src/server/endpoint-config.js';

function expectError(env: Record<string, string | undefined>, fragment: string): void {
  assert.throws(
    () => resolveEndpointConfig(env),
    (error: unknown) => {
      assert.ok(error instanceof EndpointConfigError, `expected EndpointConfigError, got ${String(error)}`);
      assert.ok(
        error.message.toLowerCase().includes(fragment.toLowerCase()),
        `message should mention "${fragment}" but was: ${error.message}`
      );
      return true;
    }
  );
}

describe('endpoint configuration seam', () => {
  describe('defaults', () => {
    it('resolves a LAN-capable default contract', () => {
      const config = resolveEndpointConfig({});
      assert.deepEqual(config, {
        bindHost: '0.0.0.0',
        bindScope: 'lan',
        port: 8787,
        protocol: 'http',
        browserOrigin: 'http://0.0.0.0:8787',
        wsUrl: 'ws://0.0.0.0:8787/ws',
        wsPath: '/ws'
      } satisfies EndpointConfig);
    });

    it('prefers an injected advertise host in the advertised URLs without touching the bind', () => {
      const config = resolveEndpointConfig({}, { advertiseHost: '192.168.1.10' });
      assert.equal(config.bindHost, '0.0.0.0');
      assert.equal(config.browserOrigin, 'http://192.168.1.10:8787');
      assert.equal(config.wsUrl, 'ws://192.168.1.10:8787/ws');
    });
  });

  describe('explicit overrides', () => {
    it('resolves an explicit LAN host and port', () => {
      const config = resolveEndpointConfig({ TDA_BIND_HOST: '192.168.1.10', TDA_PORT: '9000' });
      assert.equal(config.bindHost, '192.168.1.10');
      assert.equal(config.bindScope, 'lan');
      assert.equal(config.port, 9000);
      assert.equal(config.browserOrigin, 'http://192.168.1.10:9000');
      assert.equal(config.wsUrl, 'ws://192.168.1.10:9000/ws');
    });

    it('honours the loopback override over the LAN default', () => {
      const config = resolveEndpointConfig({ TDA_LOOPBACK_ONLY: '1' });
      assert.equal(config.bindHost, '127.0.0.1');
      assert.equal(config.bindScope, 'loopback');
      assert.equal(config.browserOrigin, 'http://127.0.0.1:8787');
      assert.equal(config.wsUrl, 'ws://127.0.0.1:8787/ws');
    });

    it('an explicit bind host wins over the loopback flag', () => {
      const config = resolveEndpointConfig({ TDA_BIND_HOST: '192.168.1.10', TDA_LOOPBACK_ONLY: '1' });
      assert.equal(config.bindHost, '192.168.1.10');
      assert.equal(config.bindScope, 'lan');
    });

    it('supports the plain PORT variable at lower precedence than TDA_PORT', () => {
      assert.equal(resolveEndpointConfig({ PORT: '9000' }).port, 9000);
      assert.equal(resolveEndpointConfig({ PORT: '9000', TDA_PORT: '9001' }).port, 9001);
    });

    it('resolves a split client/server endpoint override', () => {
      const config = resolveEndpointConfig({
        TDA_CLIENT_ORIGIN: 'http://192.168.1.10:5173',
        TDA_WS_URL: 'ws://192.168.1.10:8787/ws'
      });
      assert.equal(config.bindHost, '0.0.0.0');
      assert.equal(config.browserOrigin, 'http://192.168.1.10:5173');
      assert.equal(config.wsUrl, 'ws://192.168.1.10:8787/ws');
      assert.equal(config.wsPath, '/ws');
    });

    it('derives the ws scheme from an https client origin', () => {
      const config = resolveEndpointConfig({ TDA_CLIENT_ORIGIN: 'https://192.168.1.10:5173' });
      assert.equal(config.protocol, 'https');
      assert.equal(config.browserOrigin, 'https://192.168.1.10:5173');
      assert.equal(config.wsUrl, 'wss://0.0.0.0:8787/ws');
    });
  });

  describe('invalid configuration', () => {
    it('rejects invalid port values with an actionable message', () => {
      expectError({ TDA_PORT: 'abc' }, 'TDA_PORT');
      expectError({ TDA_PORT: '0' }, 'between 1 and 65535');
      expectError({ TDA_PORT: '99999' }, 'between 1 and 65535');
      expectError({ TDA_PORT: '8787.5' }, 'integer');
      expectError({ PORT: 'nope' }, 'PORT');
    });

    it('rejects malformed bind hosts', () => {
      expectError({ TDA_BIND_HOST: 'not a host' }, 'TDA_BIND_HOST');
      expectError({ TDA_BIND_HOST: '' }, 'TDA_BIND_HOST');
      expectError({ TDA_BIND_HOST: 'http://x' }, 'TDA_BIND_HOST');
    });

    it('rejects malformed client origins', () => {
      expectError({ TDA_CLIENT_ORIGIN: 'not a url' }, 'TDA_CLIENT_ORIGIN');
      expectError({ TDA_CLIENT_ORIGIN: 'ftp://example.com' }, 'TDA_CLIENT_ORIGIN');
    });

    it('rejects malformed ws endpoints', () => {
      expectError({ TDA_WS_URL: 'not a url' }, 'TDA_WS_URL');
      expectError({ TDA_WS_URL: 'http://host:8787/ws' }, 'TDA_WS_URL');
      expectError({ TDA_WS_URL: 'ws://host:8787/ws/path/too/deep' }, 'TDA_WS_URL');
    });

    it('rejects protocol mismatches between the page and the ws endpoint', () => {
      expectError({ TDA_CLIENT_ORIGIN: 'https://host:5173', TDA_WS_URL: 'ws://host:8787/ws' }, 'wss');
      expectError({ TDA_CLIENT_ORIGIN: 'http://host:5173', TDA_WS_URL: 'wss://host:8787/ws' }, 'ws://');
    });

    it('rejects a port inside a ws url that disagrees with the resolved port', () => {
      expectError({ TDA_PORT: '9000', TDA_WS_URL: 'ws://host:9001/ws' }, '9001');
    });
  });
});
