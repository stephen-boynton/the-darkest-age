import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

/**
 * LAN playtest ticket 07: one documented package-manager command starts the
 * LAN-playtest stack (server + LAN-exposed client) from a clean checkout.
 * This test pins the script shape so the documented workflow cannot drift.
 */

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  scripts: Record<string, string>;
};

test('dev:lan starts the server and the LAN-exposed dev client together', () => {
  const script = pkg.scripts['dev:lan'] ?? '';
  assert.match(script, /dev:server/, 'dev:lan must start the game server');
  assert.match(script, /--host/, 'dev:client must be exposed on LAN interfaces (--host)');
});

test('dev:lan reuses the existing supported scripts, no parallel command definitions', () => {
  assert.match(pkg.scripts['dev:lan'] ?? '', /dev:client/, 'dev:lan must run the same dev client script');
  assert.match(pkg.scripts['dev:server'] ?? '', /^tsx src\/server\/index\.ts$/, 'dev:server stays the thin dev entrypoint');
});
