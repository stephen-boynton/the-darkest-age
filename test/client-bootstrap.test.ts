/**
 * Client bootstrap regression test (main.ts). The browser entry point must
 * evaluate cleanly with valid query params: connect the BattleClient, reach
 * the server URL, and surface the connection state on the page. This guards
 * the module-order bug where `clientConnect()` ran before the `let client`
 * binding was initialized (temporal-dead-zone ReferenceError in the browser),
 * which no other test reached because only main.ts itself triggers it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

interface FakeSocket {
	url: string;
	onopen: ((ev?: unknown) => void) | null;
	onmessage: ((ev?: { data: string }) => void) | null;
	onclose: ((ev?: unknown) => void) | null;
	send(data: string): void;
	close(): void;
}

test('client bootstrap evaluates and connects the battle client', async () => {
	const dom = new JSDOM('<!doctype html><html><body></body></html>', {
		url: 'http://localhost:5173/?room=testroom1&mode=pve'
	});
	const g = globalThis as Record<string, unknown>;
	g.window = dom.window;
	// No-op interval source on the window itself: the bootstrap's turn-time
	// ticker would otherwise keep the event loop alive and hang the runner.
	(dom.window as unknown as Record<string, unknown>).setInterval = () => 0;
	g.document = dom.window.document;
	g.innerWidth = dom.window.innerWidth;
	g.innerHeight = dom.window.innerHeight;
	// No-op rAF: Konva batches its redraws onto animation frames.
	g.requestAnimationFrame = () => 0;
	// jsdom has no canvas backend, so the Konva stage gets an inert 2D
	// context: every property read is a no-op function returning itself.
	const inert: object = new Proxy(() => inert, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : inert), set: () => true });
	dom.window.HTMLCanvasElement.prototype.getContext = (() => inert) as never;
	// No-op interval source: the bootstrap's turn-time ticker would otherwise
	// keep the process alive and hang the test runner.
	g.setInterval = () => 0;
	const sockets: FakeSocket[] = [];
	class FakeWebSocket implements FakeSocket {
		url: string;
		onopen: ((ev?: unknown) => void) | null = null;
		onmessage: ((ev?: { data: string }) => void) | null = null;
		onclose: ((ev?: unknown) => void) | null = null;
		constructor(url: string) {
			this.url = url;
			sockets.push(this);
		}
		send(): void {}
		close(): void {}
	}
	g.WebSocket = FakeWebSocket;

	// Module evaluation IS the bug site: a TDZ ReferenceError rejects here.
	await import('../src/client/main.js');

	// The bootstrap built its screen and started exactly two connections: the
	// player session (ticket 01) and the battle room client.
	assert.equal(sockets.length, 2);
	const socket = sockets.find(s => /testroom1/.test(s.url));
	assert.ok(socket, 'the battle client should have opened a room socket');
	assert.match(socket.url, /testroom1/);
	const sessionSocket = sockets.find(s => !/testroom1/.test(s.url));
	assert.ok(sessionSocket, 'the session client should have opened a session socket');
	const statusLine = dom.window.document.getElementById('connection-status');
	assert.ok(statusLine, 'status line should exist');
	assert.equal(statusLine.textContent, 'Connecting…');
});
