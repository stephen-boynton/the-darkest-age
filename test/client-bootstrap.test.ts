/**
 * Client bootstrap smoke test (main.ts). The browser entry point must
 * evaluate cleanly with no room in the URL and open on the DOM lobby: with a
 * saved display name it connects one socket and establishes a session. This
 * also guards module-order bugs (temporal-dead-zone ReferenceErrors at module
 * evaluation), which only main.ts itself can trigger.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

interface FakeSocket {
	url: string;
	onopen: ((ev?: unknown) => void) | null;
	onmessage: ((ev?: { data: string }) => void) | null;
	onclose: ((ev?: unknown) => void) | null;
	sent: string[];
	send(data: string): void;
	close(): void;
}

test('client bootstrap opens on the lobby and connects one session socket', async () => {
	const dom = new JSDOM('<!doctype html><html><body></body></html>', {
		url: 'http://localhost:5173/?server=ws://game-host:8787'
	});
	dom.window.localStorage.setItem('darkest-age:display-name', 'Ann');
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
		readonly sent: string[] = [];
		send(data: string): void { this.sent.push(data); }
		close(): void {}
	}
	g.WebSocket = FakeWebSocket;

	// Module evaluation IS the bug site: a TDZ ReferenceError rejects here.
	await import('../src/client/main.js');

	// One connection carries the session, the lobby, and the battle.
	assert.equal(sockets.length, 1);
	const socket = sockets[0]!;
	assert.equal(socket.url, 'ws://game-host:8787');
	socket.onopen?.();
	assert.deepEqual(socket.sent.map(data => JSON.parse(data) as unknown), [{ t: 'session_establish', displayName: 'Ann' }]);

	// The lobby shows (not the battle stage) with the saved name in its chip,
	// covered by the connecting overlay until the session is up.
	const doc = dom.window.document;
	assert.equal(doc.getElementById('battle-stage')!.style.display, 'none');
	assert.equal((doc.getElementById('lobby') as HTMLElement).hidden, false);
	assert.equal((doc.querySelector('.chip input') as HTMLInputElement).value, 'Ann');
	assert.equal((doc.getElementById('connection-overlay') as HTMLElement).hidden, false);

	socket.onmessage?.({ data: JSON.stringify({ t: 'session_established', playerId: 'p1', credential: 'cred-0000000000000000' }) });
	socket.onmessage?.({ data: JSON.stringify({ t: 'room_list', rooms: [{ roomId: 'r1', mode: 'coop', status: 'lobby', hostName: 'Bo', seatsFilled: 1, seatsTotal: 2 }] }) });
	assert.equal((doc.getElementById('connection-overlay') as HTMLElement).hidden, true);
	assert.match(doc.querySelector('.rail')!.textContent!, /Bo/);
	assert.equal(dom.window.sessionStorage.getItem('darkest-age:session-credential'), 'cred-0000000000000000');
});
