/**
 * Event-batch animator (ticket 05). Pure presentation: turns authoritative
 * update batches into ordered visual playback while the server's view stays
 * the only committed battle state. The animator never mutates or simulates
 * battle state — it only sequences events, exposes them for logs and temporary
 * damage/effect feedback, and decides when an authoritative update may be
 * committed to the client and its input unlocked.
 *
 * Timing is injectable (a per-event hold, `eventMs`, on an injected clock), so all
 * behavior is deterministic in pure tests and the real per-event pacing is a
 * presentation decision, not a rules one.
 */

/** One authoritative update as delivered by the transport (opaque payloads). */
export interface BatchUpdate {
  events: readonly unknown[];
  view: unknown;
  validActions: unknown[];
  ackSeq: number | null;
  turnMsRemaining: number | null;
}

/** What the animator produces once a batch has finished playing. */
export interface CommittedUpdate extends BatchUpdate {
  events: readonly unknown[];
}

/** Injectable timer surface; the browser maps window timers onto this. */
export interface AnimatorClock {
  schedule(fn: () => void, delayMs: number): number;
  cancel(id: number): void;
}

/** A single played event with its position: enough for an event log and temporary damage/effect feedback. */
export interface PlayedEvent {
  readonly event: unknown;
  /** Zero-based position of this event within its batch. */
  readonly index: number;
  /** Zero-based position of the batch among all applied batches. */
  readonly batchIndex: number;
}

export interface EventBatchAnimatorOptions {
  clock: AnimatorClock;
  /**
   * How long an event holds, in milliseconds, once it starts playing: the gap
   * before the next event plays (or, for a batch's final event, before the
   * batch commits). A batch's first event also waits its own hold as the
   * lead-in before it plays.
   */
  eventMs: (event: unknown) => number;
  /** Fires each time one event starts playing; the event object is exposed read-only. */
  onEventPlayed?: (played: PlayedEvent) => void;
  /** Fires exactly once per batch, after its final event has finished playing. */
  onCommit: (commit: CommittedUpdate) => void;
  /** Fires whenever the input lock state transitions. */
  onLockChange?: (locked: boolean) => void;}

/** How long the battle client holds each played event, in milliseconds. */
export const EVENT_MS = 600;
/** A roll holds longer, so the die reads before its branch effects play. */
export const DIE_ROLLED_MS = 900;

/** How long the battle client holds events, in milliseconds; `aiThinkMs` is extra time at the start of an AI seat's turn. */
export interface EventPacing {
  readonly eventMs: number;
  readonly dieRolledMs: number;
  readonly aiThinkMs: number;
}

/** The pacing without a settings file: `EVENT_MS`, `DIE_ROLLED_MS` and no think pause. */
export const DEFAULT_PACING: EventPacing = { eventMs: EVENT_MS, dieRolledMs: DIE_ROLLED_MS, aiThinkMs: 0 };

/**
 * The battle client's per-event hold (`eventMs`): `dieRolledMs` for a `DieRolled`, `eventMs` for any other event,
 * plus `aiThinkMs` on a `TurnStarted` of an AI seat, so the player sees whose turn it is before the AI's first
 * play. `isAiSeat` says whether a combatant index is an AI's.
 */
export function battleEventMs(event: unknown, pacing: EventPacing = DEFAULT_PACING, isAiSeat: (combatantIndex: number) => boolean = () => false): number {
  const shape = event && typeof event === 'object' ? (event as { type?: unknown; activeIndex?: unknown }) : {};
  if (shape.type === 'DieRolled') return pacing.dieRolledMs;
  if (shape.type === 'TurnStarted' && typeof shape.activeIndex === 'number' && isAiSeat(shape.activeIndex)) return pacing.eventMs + pacing.aiThinkMs;
  return pacing.eventMs;
}

interface QueuedBatch {
  readonly update: BatchUpdate;
  readonly batchIndex: number;
}

export class EventBatchAnimator {
  private readonly clock: AnimatorClock;
  private readonly eventMs: (event: unknown) => number;
  private readonly onEventPlayed?: ((played: PlayedEvent) => void) | undefined;
  private readonly onCommit: (commit: CommittedUpdate) => void;
  private readonly onLockChange?: ((locked: boolean) => void) | undefined;

  private queue: QueuedBatch[] = [];
  private timerId: number | null = null;
  private playing: { batch: QueuedBatch; index: number } | null = null;
  private nextBatchIndex = 0;
  private locked = false;

  constructor(options: EventBatchAnimatorOptions) {
    this.clock = options.clock;
    this.eventMs = options.eventMs;
    this.onEventPlayed = options.onEventPlayed;
    this.onCommit = options.onCommit;
    this.onLockChange = options.onLockChange;
  }

  isInputLocked(): boolean {
    return this.locked;
  }

  private current: PlayedEvent | null = null;

  /** The event currently playing, if any; exposed read-only for feedback overlays. */
  currentEvent(): PlayedEvent | null {
    return this.current;
  }

  /** Applies one authoritative update. Empty batches commit immediately; others queue and play in order. */
  applyUpdate(update: BatchUpdate): void {
    const batch: QueuedBatch = { update, batchIndex: this.nextBatchIndex++ };
    if (this.playing) {
      this.queue.push(batch);
      return;
    }
    if (update.events.length === 0) {
      // Reconnect snapshots and event-less updates commit instantly: no fake
      // animation, no input lock, and no committed-state delay.
      this.commit(batch);
      return;
    }
    this.lockInput();
    this.playing = { batch, index: -1 };
    this.scheduleNextEvent();
  }

  /**
   * Drops every queued batch and any animating batch (e.g. a connection loss
   * invalidated what was playing). Returns to idle with input unlocked; no
   * commit fires for dropped batches.
   */
  reset(): void {
    if (this.timerId !== null) {
      this.clock.cancel(this.timerId);
      this.timerId = null;
    }
    this.queue = [];
    this.playing = null;
    this.current = null;
    this.unlockInput();
  }

  // --- internals ---

  private scheduleNextEvent(): void {
    const playing = this.playing;
    if (!playing) return;
    // The playing event's hold, or the first event's hold as the lead-in.
    const holding = playing.batch.update.events[Math.max(playing.index, 0)];
    this.timerId = this.clock.schedule(() => this.onEventTimer(), this.eventMs(holding));
  }

  private onEventTimer(): void {
    this.timerId = null;
    const playing = this.playing;
    if (!playing) return;
    const events = playing.batch.update.events;
    if (playing.index >= events.length - 1) {
      // The final event's playback window has elapsed: the authoritative view
      // commits now, then the next queued batch starts (input unlocks only
      // when nothing else is waiting).
      this.playing = null;
      this.current = null;
      this.commit(playing.batch);
      this.drainQueue();
      return;
    }
    const index = playing.index + 1;
    const event = events[index]!;
    playing.index = index;
    this.current = { event, index, batchIndex: playing.batch.batchIndex };
    this.onEventPlayed?.(this.current);
    this.scheduleNextEvent();
  }

  /** Starts the next queued batch, committing empty batches inline; unlocks
   *  input only when the queue is exhausted. */
  private drainQueue(): void {
    for (;;) {
      const next = this.queue.shift();
      if (!next) {
        this.unlockInput();
        return;
      }
      if (next.update.events.length === 0) {
        this.commit(next);
        continue;
      }
      this.playing = { batch: next, index: -1 };
      this.scheduleNextEvent();
      return;
    }
  }

  private commit(batch: QueuedBatch): void {
    const { update } = batch;
    this.onCommit({
      events: update.events,
      view: update.view,
      validActions: update.validActions,
      ackSeq: update.ackSeq,
      turnMsRemaining: update.turnMsRemaining
    });
  }

  private lockInput(): void {
    if (this.locked) return;
    this.locked = true;
    this.onLockChange?.(true);
  }

  private unlockInput(): void {
    if (!this.locked) return;
    this.locked = false;
    this.onLockChange?.(false);
  }
}
