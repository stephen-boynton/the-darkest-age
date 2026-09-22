import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import {
  buildStartupBanner,
  formatStartupFailure,
  buildRoomEntryUrls,
  buildRoomEntryBanner,
  type StartupFailureKind
} from '../src/server/startup-diagnostics.js';
import { EndpointConfigError, resolveEndpointConfig } from '../src/server/endpoint-config.js';

const LAN = resolveEndpointConfig({ TDA_BIND_HOST: '0.0.0.0', TDA_PORT: '8787' });
const LAN_IP = resolveEndpointConfig({ TDA_BIND_HOST: '192.168.1.10', TDA_PORT: '9000' });
const LOOPBACK = resolveEndpointConfig({ TDA_LOOPBACK_ONLY: '1' });

describe('startup diagnostics seam', () => {
  describe('startup banner', () => {
    it('reports the effective listening address and port, not merely the requested value', () => {
      const lines = buildStartupBanner(LAN_IP);
      const text = lines.join('\n');
      assert.ok(text.includes('192.168.1.10'), text);
      assert.ok(text.includes('9000'), text);
    });

    it('reports the browser URL and the WebSocket endpoint', () => {
      const text = buildStartupBanner(LAN_IP).join('\n');
      assert.ok(text.includes('http://192.168.1.10:9000'), text);
      assert.ok(text.includes('ws://192.168.1.10:9000/ws'), text);
    });

    it('distinguishes LAN-accessible from loopback-only binds', () => {
      const lanText = buildStartupBanner(LAN_IP).join('\n');
      assert.ok(/LAN/i.test(lanText), lanText);
      assert.ok(!/loopback/i.test(lanText), lanText);

      const loopbackText = buildStartupBanner(LOOPBACK).join('\n');
      assert.ok(/loopback/i.test(loopbackText), loopbackText);
      assert.ok(/only (this machine|this host)|only/i.test(loopbackText), loopbackText);
      // The distinction must be explicit: a loopback bind is not LAN-accessible.
      assert.ok(!(/LAN/i.test(loopbackText) && !/not .*LAN|LAN.*only|loopback/i.test(loopbackText)), loopbackText);
    });

    it('identifies the development-only limitations: process-local sessions, restart loss, no production guarantees', () => {
      const text = buildStartupBanner(LAN).join('\n').toLowerCase();
      assert.ok(text.includes('process-local') || text.includes('process local'), text);
      assert.ok(text.includes('restart'), text);
      // No TLS/auth/persistence/scaling promises.
      for (const limitation of ['tls', 'auth', 'persist', 'scal']) {
        assert.ok(text.includes(limitation), `banner should mention "${limitation}": ${text}`);
      }
    });

    it('never mentions credentials, tokens, secrets, or hidden battle data', () => {
      const text = buildStartupBanner(LAN).join('\n').toLowerCase();
      for (const forbidden of ['credential', 'token', 'secret', 'password', 'deck', 'seed']) {
        assert.ok(!text.includes(forbidden), `banner must not contain "${forbidden}": ${text}`);
      }
    });

    it('produces concise, line-separated output a host can copy to players', () => {
      const lines = buildStartupBanner(LAN);
      assert.ok(lines.length > 0 && lines.length <= 12, `expected concise banner, got ${lines.length} lines`);
      for (const line of lines) {
        assert.equal(line, line.trimEnd());
      }
    });
  });

  describe('actionable failure formatting', () => {
    it('formats an invalid configuration error with the underlying actionable message', () => {
      const error = new EndpointConfigError("TDA_PORT must be an integer between 1 and 65535, got 'abc'");
      const text = formatStartupFailure('config', error);
      assert.ok(text.includes('TDA_PORT'), text);
      assert.ok(/choose|fix|set|use/i.test(text), text);
    });

    it('formats an occupied port with guidance to stop the conflicting process or choose another port', () => {
      const text = formatStartupFailure('bind', Object.assign(new Error('listen EADDRINUSE: address already in use 0.0.0.0:8787'), { code: 'EADDRINUSE' }));
      assert.ok(/port 8787/i.test(text), text);
      assert.ok(/in use|already/i.test(text), text);
      assert.ok(/choose another port|stop the conflicting process|TDA_PORT/i.test(text), text);
    });

    it('formats a generic bind failure as actionable without leaking internal detail', () => {
      const text = formatStartupFailure('bind', Object.assign(new Error('EACCES'), { code: 'EACCES' }));
      assert.ok(/bind|listen/i.test(text), text);
      assert.ok(/choose another port|host|permission|TDA_BIND_HOST|TDA_PORT/i.test(text), text);
    });

    it('covers every failure kind through the documented kind union', () => {
      const kinds: StartupFailureKind[] = ['config', 'bind', 'runtime'];
      for (const kind of kinds) {
        const text = formatStartupFailure(kind, new Error('boom'));
        assert.equal(typeof text, 'string');
        assert.ok(text.length > 0);
      }
    });

    it('formats a runtime initialization failure pointing at the health endpoint', () => {
      const text = formatStartupFailure('runtime', new Error('catalog missing'));
      assert.ok(/health/i.test(text), text);
      assert.ok(/restart|retry/i.test(text), text);
    });
  });

  describe('room entry URLs', () => {
    it('builds a host URL and a LAN URL for the same room', () => {
      const { hostUrl, lanUrl } = buildRoomEntryUrls(LAN_IP);
      assert.ok(hostUrl.includes('localhost:5173'), hostUrl);
      assert.ok(lanUrl.includes('192.168.1.10:5173'), lanUrl);
      // Same shared room by default.
      const room = /[?&]room=([^&]+)/.exec(hostUrl)?.[1];
      assert.equal(room, 'playtest');
      assert.equal(/[?&]room=([^&]+)/.exec(lanUrl)?.[1], room);
      // Both point at the effective server endpoint, whose page origin differs
      // from the Vite client origin -> explicit ?server= override.
      assert.ok(hostUrl.includes('?server='), hostUrl);
      assert.ok(lanUrl.includes(`ws://192.168.1.10:9000/ws`), lanUrl);
    });

    it('honours a configured client port, room, and mode', () => {
      const { hostUrl, lanUrl } = buildRoomEntryUrls(LAN_IP, {
        clientPort: 8000,
        room: 'alpha-1',
        mode: 'coop'
      });
      assert.ok(/localhost:8000/.test(hostUrl), hostUrl);
      assert.ok(/192\.168\.1\.10:8000/.test(lanUrl), lanUrl);
      assert.ok(/room=alpha-1/.test(hostUrl), hostUrl);
      assert.ok(/mode=coop/.test(hostUrl), hostUrl);
      assert.equal(/room=alpha-1/.test(lanUrl), true);
    });

    it('uses the effective endpoint port and ws path', () => {
      const { lanUrl } = buildRoomEntryUrls(LOOPBACK);
      assert.ok(lanUrl.includes('ws://127.0.0.1:8787/ws'), lanUrl);
    });

    it('emits a copy-paste line block labelling host and lan', () => {
      const { hostUrl, lanUrl } = buildRoomEntryUrls(LAN_IP);
      const lines = buildRoomEntryBanner({ hostUrl, lanUrl });
      const text = lines.join('\n');
      assert.ok(text.includes('host:'), text);
      assert.ok(text.includes('lan:'), text);
      assert.equal(lines.length, 3);
      // Never leaks secrets/credentials.
      for (const forbidden of ['credential', 'token', 'secret', 'password', 'seed']) {
        assert.ok(!text.includes(forbidden), `must not contain "${forbidden}": ${text}`);
      }
    });
  });
});
