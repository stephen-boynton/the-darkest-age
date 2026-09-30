// Ticket 05: event-batch animator — pure tests. The animator turns
// authoritative update batches into ordered visual playback while the server's
// view stays the only committed battle state. All timing is injectable, so
// every assertion is deterministic and no real browser is involved.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { battleEventMs, EventBatchAnimator, type AnimatorClock, type BatchUpdate } from '../src/client/event-batch-animator.js';

// --- fakes ---

/** Manual clock: scheduled timers are fired explicitly by the test. */
class FakeClock implements AnimatorClock {
  private counter = 0;
  private now = 0;
  readonly timers: Array<{ id: number; fireAt: number; fn: () => void; cancelled: boolean }> = [];
  schedule(fn: () => void, delayMs: number): number {
    const id = ++this.counter;
    this.timers.push({ id, fireAt: this.now + delayMs, fn, cancelled: false });
    return id;
  }
  cancel(id: number): void {
    const timer = this.timers.find(t => t.id === id);
    if (timer) timer.cancelled = true;
  }
  /** Elapses time; fires due timers one at a time in due order, moving the
   *  clock to each timer's exact fire time so timers scheduled by earlier
   *  firings get correct intermediate timestamps. */
  advance(elapsedMs: number): void {
    const until = this.now + elapsedMs;
    for (;;) {
      const due = this.timers.filter(t => !t.cancelled && t.fireAt <= until).sort((a, b) => a.fireAt - b.fireAt)[0];
      if (!due) break;
      this.now = due.fireAt;
      due.cancelled = true;
      due.fn();
    }
    this.now = until;
  }
  pending(): number {
    return this.timers.filter(t => !t.cancelled).length;
  }
}

interface Harness {
  animator: EventBatchAnimator;
  clock: FakeClock;
  played: Array<{ event: unknown; index: number; batchIndex: number }>;
  commits: Array<{ view: unknown; validActions: unknown[]; ackSeq: number | null; turnMsRemaining: number | null; events: readonly unknown[] }>;
  locks: boolean[];
}

/** A fixed hold for every event, or a per-event hold. */
function makeHarness(eventMs: number | ((event: unknown) => number) = 400): Harness {
  const clock = new FakeClock();
  const played: Harness['played'] = [];
  const commits: Harness['commits'] = [];
  const locks: boolean[] = [];
  const animator = new EventBatchAnimator({
    clock,
    eventMs: typeof eventMs === 'number' ? () => eventMs : eventMs,
    onEventPlayed: p => played.push(p),
    onCommit: commit => commits.push(commit),
    onLockChange: locked => locks.push(locked)
  });
  return { animator, clock, played, commits, locks };
}

function update(events: unknown[], extras?: Partial<BatchUpdate>): BatchUpdate {
  return { events, view: { activeIndex: 0 }, validActions: [], ackSeq: 3, turnMsRemaining: 45000, ...extras };
}

// --- ordering, timing, commit ---

test('an update with events queues one batch and plays its events in order with fixed per-event timing', () => {
  const { animator, clock, played } = makeHarness(400);
  const events = [{ type: 'CardPlayed' }, { type: 'DamageDealt' }, { type: 'BlockGained' }];
  animator.applyUpdate(update(events));

  assert.equal(played.length, 0, 'nothing plays until the first interval elapses');
  clock.advance(400);
  assert.deepEqual(played.map(p => p.event), [events[0]]);
  clock.advance(400);
  assert.deepEqual(played.map(p => p.event), [events[0], events[1]]);
  clock.advance(400);
  assert.deepEqual(played.map(p => p.event), events, 'all three play in order');
  assert.deepEqual(played.map(p => p.index), [0, 1, 2]);
});

test('each event holds for its own duration, so a batch with mixed durations paces each event by its own hold', () => {
  const holds: Record<string, number> = { CardPlayed: 400, DieRolled: 900, DamageDealt: 400 };
  const { animator, clock, played, commits } = makeHarness(event => holds[(event as { type: string }).type]!);
  animator.applyUpdate(update([{ type: 'CardPlayed' }, { type: 'DieRolled' }, { type: 'DamageDealt' }]));

  clock.advance(400);
  assert.deepEqual(played.map(p => p.index), [0], 'the first event plays after its own hold as the lead-in');
  clock.advance(400);
  assert.deepEqual(played.map(p => p.index), [0, 1], 'the 400 ms event held 400 ms before the roll');
  clock.advance(899);
  assert.deepEqual(played.map(p => p.index), [0, 1], 'the roll is still holding just before 900 ms');
  clock.advance(1);
  assert.deepEqual(played.map(p => p.index), [0, 1, 2], 'the next event plays once the roll has held 900 ms');
  clock.advance(399);
  assert.equal(commits.length, 0, "the final event's own hold has not elapsed");
  clock.advance(1);
  assert.equal(commits.length, 1, "commit fires as the final event's own hold completes");
});

test('the battle client holds a roll 900 ms before its branch effects play, and every other event 600 ms', () => {
  const { animator, clock, played, commits } = makeHarness(battleEventMs);
  animator.applyUpdate(update([
    { type: 'CardPlayed', combatantIndex: 0, cardId: 'gamble' },
    { type: 'DieRolled', combatantIndex: 0, cardId: 'gamble', sides: 6, hitsOn: 4, value: 5, success: true },
    { type: 'DamageDealt', sourceIndex: 0, targetIndex: 1, amount: 12, blocked: 0, cause: 'damage' }
  ]));

  clock.advance(600);
  assert.deepEqual(played.map(p => p.index), [0]);
  clock.advance(600);
  assert.deepEqual(played.map(p => p.index), [0, 1], 'the played card holds 600 ms before the roll');
  clock.advance(899);
  assert.deepEqual(played.map(p => p.index), [0, 1], 'the branch effect waits while the roll holds');
  clock.advance(1);
  assert.deepEqual(played.map(p => p.index), [0, 1, 2], 'the branch effect plays once the roll has held 900 ms');
  clock.advance(600);
  assert.equal(commits.length, 1);
});

test('the authoritative view commits only after the final event finishes playing', () => {
  const { animator, clock, commits } = makeHarness(400);
  animator.applyUpdate(update([{ type: 'DamageDealt' }, { type: 'BlockGained' }]));

  clock.advance(400);
  assert.equal(commits.length, 0, 'first event played, batch still animating');
  clock.advance(400);
  assert.equal(commits.length, 0, 'final event played, its window has not elapsed');
  clock.advance(400);
  assert.equal(commits.length, 1, "commit fires as the final event's playback window completes");
  assert.deepEqual(commits[0]!.events, [{ type: 'DamageDealt' }, { type: 'BlockGained' }]);
  assert.deepEqual(commits[0]!.view, { activeIndex: 0 });
  assert.equal(commits[0]!.ackSeq, 3);
  assert.equal(commits[0]!.turnMsRemaining, 45000);
});

test('the committed view is the server payload by reference — never re-derived or mutated', () => {
  const { animator, clock, commits } = makeHarness();
  const view = { activeIndex: 1, combatants: [{ hp: 10 }] };
  animator.applyUpdate(update([{ type: 'DamageDealt' }], { view }));
  clock.advance(800);
  assert.equal(commits[0]!.view, view, 'same object reference');
});

// --- input locking ---

test('input is reported locked while a batch animates and available again after commit', () => {
  const { animator, clock, locks } = makeHarness(400);
  assert.equal(animator.isInputLocked(), false, 'idle: input available');

  animator.applyUpdate(update([{ type: 'DamageDealt' }, { type: 'BlockGained' }]));
  assert.equal(animator.isInputLocked(), true, 'locked from the moment the batch starts');
  clock.advance(400);
  assert.equal(animator.isInputLocked(), true, 'first event played, batch still animating');
  clock.advance(400);
  assert.equal(animator.isInputLocked(), true, 'final event played, its window has not elapsed');
  clock.advance(400);
  assert.equal(animator.isInputLocked(), false, 'available after the batch commits');
  assert.equal(animator.isInputLocked(), false, 'stays available once idle');

  assert.deepEqual(locks, [true, false], 'lock when the batch starts, unlock when it commits');
});

test('empty updates never lock input and commit immediately with no fake animation', () => {
  const { animator, clock, commits, played } = makeHarness(400);
  animator.applyUpdate(update([], { ackSeq: null }));

  assert.equal(commits.length, 1, 'reconnect snapshot commits immediately');
  assert.equal(commits[0]!.ackSeq, null);
  assert.deepEqual(commits[0]!.events, []);
  assert.equal(played.length, 0, 'no fake event playback');
  assert.equal(clock.pending(), 0, 'no timers scheduled');
  assert.equal(animator.isInputLocked(), false);
  clock.advance(5000);
  assert.equal(commits.length, 1, 'still exactly one commit');
});

test('an empty update queues behind an animating batch and commits right after it', () => {
  const { animator, clock, commits } = makeHarness(400);
  animator.applyUpdate(update([{ type: 'DamageDealt' }]));
  animator.applyUpdate(update([]));
  assert.equal(commits.length, 0, 'empty update waits behind the animating batch');
  clock.advance(800);
  assert.equal(commits.length, 2, 'animating batch commits, then the empty update commits immediately');
  assert.deepEqual(commits[1]!.events, []);
});

// --- successive queued updates ---

test('successive updates queue: the second batch plays only after the first commits', () => {
  const { animator, clock, played, commits } = makeHarness(400);
  animator.applyUpdate(update([{ type: 'DamageDealt', amount: 5 }]));
  animator.applyUpdate(update([{ type: 'Healed', amount: 5 }], { ackSeq: 4 }));

  clock.advance(400);
  assert.deepEqual(played.map(p => p.event), [{ type: 'DamageDealt', amount: 5 }], 'first batch event plays at its own interval');
  assert.equal(commits.length, 0, 'the final event has not finished playing yet');
  assert.equal(played.length, 1, 'the second batch has not started playing yet');
  clock.advance(400);
  assert.equal(commits.length, 1, 'the first batch commits once its final event has finished playing');
  assert.equal(played.length, 1);
  clock.advance(400);
  assert.deepEqual(played.map(p => p.event), [
    { type: 'DamageDealt', amount: 5 },
    { type: 'Healed', amount: 5 }
  ], 'second batch plays only after the first finished');
  clock.advance(400);
  assert.equal(commits.length, 2, 'both batches have committed in order');
  assert.equal(commits[1]!.ackSeq, 4);
});

test('queued batches play strictly in FIFO order, including one queued behind an empty batch', () => {
  const { animator, clock, commits } = makeHarness(400);
  animator.applyUpdate(update([{ type: 'A' }], { ackSeq: 1 }));
  animator.applyUpdate(update([{ type: 'B' }, { type: 'C' }], { ackSeq: 2 }));
  animator.applyUpdate(update([], { ackSeq: 3 }));

  clock.advance(400);
  clock.advance(400);
  clock.advance(400);
  clock.advance(400);
  clock.advance(400);
  assert.deepEqual(commits.map(c => c.ackSeq), [1, 2, 3], 'FIFO commit order across queued batches');
  assert.equal(clock.pending(), 0, 'no timers leak after the queue drains');
});

test('a non-empty batch queued behind an empty one still plays and input stays locked until it commits', () => {
  const { animator, clock, played, commits, locks } = makeHarness(400);
  animator.applyUpdate(update([{ type: 'DamageDealt' }], { ackSeq: 1 }));
  animator.applyUpdate(update([], { ackSeq: 2 }));
  animator.applyUpdate(update([{ type: 'Healed' }], { ackSeq: 3 }));

  clock.advance(800);
  assert.deepEqual(commits.map(c => c.ackSeq), [1, 2], 'animating batch commits, then the empty one');
  assert.equal(animator.isInputLocked(), true, 'still locked: the third batch is now playing');
  clock.advance(800);
  assert.deepEqual(played.map(p => p.event), [{ type: 'DamageDealt' }, { type: 'Healed' }]);
  assert.deepEqual(commits.map(c => c.ackSeq), [1, 2, 3], 'the third batch was not stranded');
  assert.equal(animator.isInputLocked(), false, 'input unlocks only after the last batch commits');
  assert.deepEqual(locks, [true, false], 'exactly one lock cycle across all three batches');
});

// --- event exposure without state mutation ---

test('event playback exposes each event with its batch position for logs and effect feedback', () => {
  const { animator, clock, played } = makeHarness(400);
  animator.applyUpdate(update([{ type: 'DamageDealt' }, { type: 'ActorDied' }]));
  animator.applyUpdate(update([{ type: 'TurnStarted' }], { ackSeq: 2 }));

  clock.advance(1600);
  assert.deepEqual(played, [
    { event: { type: 'DamageDealt' }, index: 0, batchIndex: 0 },
    { event: { type: 'ActorDied' }, index: 1, batchIndex: 0 },
    { event: { type: 'TurnStarted' }, index: 0, batchIndex: 1 }
  ], 'playback callback carries the event, in-batch index, and which batch is playing');
});

test('the animator exposes the currently playing event without letting playback mutate it', () => {
  const { animator, clock } = makeHarness(400);
  const event = { type: 'DamageDealt', amount: 5 } as Record<string, unknown>;
  animator.applyUpdate(update([event, { type: 'BlockGained' }]));
  clock.advance(400);

  const current = animator.currentEvent();
  assert.deepEqual(current, { event, index: 0, batchIndex: 0 });
  assert.equal(current!.event, event, 'same reference, read-only exposure');
  assert.equal(animator.currentEvent(), current, 'stable until the next event starts');
  clock.advance(400);
  clock.advance(400);
  assert.equal(animator.currentEvent(), null, 'batch finished: nothing is playing');
});

test('reset drops the queue and any animating batch, returning to idle with unlocked input', () => {
  const { animator, clock, commits } = makeHarness(400);
  animator.applyUpdate(update([{ type: 'DamageDealt' }]));
  animator.applyUpdate(update([{ type: 'Healed' }]));
  animator.reset();

  assert.equal(animator.isInputLocked(), false);
  clock.advance(10000);
  assert.equal(commits.length, 0, 'no commit fires after reset');
  assert.equal(clock.pending(), 0);
  assert.equal(animator.currentEvent(), null);
});

test('battleEventMs holds a die longer, and an AI seat\'s turn start for its think time on top', () => {
  const pacing = { eventMs: 700, dieRolledMs: 1100, aiThinkMs: 1500 };
  const isAi = (index: number): boolean => index === 1;
  assert.equal(battleEventMs({ type: 'CardPlayed' }, pacing, isAi), 700);
  assert.equal(battleEventMs({ type: 'DieRolled' }, pacing, isAi), 1100);
  assert.equal(battleEventMs({ type: 'TurnStarted', activeIndex: 0 }, pacing, isAi), 700, 'a human seat gets no think pause');
  assert.equal(battleEventMs({ type: 'TurnStarted', activeIndex: 1 }, pacing, isAi), 2200, 'an AI seat holds eventMs + aiThinkMs');
  assert.equal(battleEventMs(undefined, pacing, isAi), 700);
});

test('battleEventMs defaults to 600 ms, 900 ms for a die, and no think pause', () => {
  assert.equal(battleEventMs({ type: 'CardPlayed' }), 600);
  assert.equal(battleEventMs({ type: 'DieRolled' }), 900);
  assert.equal(battleEventMs({ type: 'TurnStarted', activeIndex: 1 }), 600);
});
