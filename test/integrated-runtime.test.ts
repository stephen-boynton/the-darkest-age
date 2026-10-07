// Prove the integrated authoritative runtime end to end, through the Room
// lobby: create, join, pick decks, ready, start, win, rematch, and abandon.
// The tests drive the real room runtime over in-memory sockets with an
// injectable clock, the real protocol, the real rules seam, and the real
// Session. The shipped content catalog has no draw effects, so the
// documented test-only session factory seam (RoomRuntimeOptions.sessionFor)
// injects populated hands plus one extra draw card — battle rules, redaction,
// timers, and transport are the production paths.
// Boundaries (transport-only sockets, pure Session, untouched Rules, client
// bundle restrictions) are asserted statically.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  RoomRuntime,
  type Clock,
  type RoomSocket,
} from "../src/server/room-runtime.js";
import { fixtureCatalog } from "./content-fixture.js";
import {
  replay,
  BattleSession,
  redactEventsForViewer,
} from "../src/session/index.js";
import { createBattleFromSpecs } from "../src/rules/index.js";
import type { CardRow } from "../src/rules/types.js";
import type { BattleCatalog } from "../src/session/index.js";
import {
  combatantSpecFor,
  type CanonicalClass,
} from "../src/content/classes.js";
import type { ModeSeat } from "../src/content/modes.js";
import type {
  BattleEvent,
  BattleState,
  CardDefinition,
  CombatantSpec,
  Intent,
  Mode,
} from "../src/rules/types.js";
import type { ServerMsg } from "../src/net/protocol.js";
import type { BatchUpdate } from "../src/client/event-batch-animator.js";
import { EventBatchAnimator } from "../src/client/event-batch-animator.js";

const shipped = fixtureCatalog;

// --- Test content: shipped cards plus one draw card so battles can progress ---

const focus: CardDefinition = {
  id: "focus",
  name: "Focus",
  colour: "red",
  actionCost: 1,
  action: [{ kind: "draw", amount: 3 }],
};
const cards = new Map<string, CardDefinition>(
  [...shipped.cards, focus].map((card) => [card.id, card]),
);
const brawl: readonly string[] = [
  "attack",
  "attack",
  "attack",
  "fire_strike",
  "focus",
  "focus",
];
const aiCast: readonly string[] = ["attack", "focus", "focus"];
const testClass = (
  name: string,
  maxHp: number,
  energy: number,
  defaultDeck: string,
): CanonicalClass => ({
  name,
  description: name,
  classType: "both",
  maxHp,
  energy,
  handDraw: 4,
  initiativeBonus: 0,
  defaultDeck,
});
const classes = new Map<string, CanonicalClass>([
  ...shipped.classes,
  ["brawler", testClass("Brawler", 40, 3, "brawl")],
  ["caster", testClass("Caster", 40, 3, "ai_cast")],
  ["coop_brawler", testClass("Coop Brawler", 35, 3, "brawl")],
  ["boss_caster", testClass("Boss Caster", 60, 4, "ai_cast")],
]);
const modeSpecs: Record<Mode, readonly ModeSeat[]> = {
  ...shipped.modeSpecs,
  pve: [
    {
      id: "player",
      name: "Player",
      team: 0,
      controller: "human",
      classId: "brawler",
    },
    {
      id: "enemy",
      name: "Enemy",
      team: 1,
      controller: "ai",
      classId: "caster",
    },
  ],
  coop: [
    {
      id: "warden",
      name: "Warden",
      team: 0,
      controller: "human",
      classId: "coop_brawler",
    },
    {
      id: "pyre",
      name: "Pyre",
      team: 0,
      controller: "human",
      classId: "coop_brawler",
    },
    {
      id: "wight",
      name: "Wight",
      team: 1,
      controller: "ai",
      classId: "boss_caster",
    },
  ],
};
/** A mode's seats flattened with their classes' default decks. */
const flatSpecs = (mode: Mode): CombatantSpec[] =>
  modeSpecs[mode].map((seat) =>
    combatantSpecFor(seat, seat.classId, classes.get(seat.classId)!),
  );
const decks = new Map<string, { readonly cards: readonly string[] }>([
  ...shipped.decks,
  ["brawl", { cards: brawl }],
  ["ai_cast", { cards: aiCast }],
]);
const testCatalog: BattleCatalog & { addedEnemyClass: string } = {
  modeSpecs,
  classes,
  decks,
  cards: [...cards.values()],
  addedEnemyClass: shipped.addedEnemyClass,
};

/**
 * The documented test-only session factory seam: the production Session over
 * the rules seam, with populated starting hands (the shipped content has no
 * initial draw). Used identically by the room runtime and by the direct
 * Session replay comparison, so both sides stay byte-identical.
 */
function makeInjectedSession(
  from: Mode | readonly CombatantSpec[],
  seed: number,
): BattleSession {
  const state: BattleState = createBattleFromSpecs(
    typeof from === "string" ? flatSpecs(from) : from,
    seed,
    decks,
  );
  for (const combatant of state.combatants)
    combatant.hand = ["attack", "fire_strike", "focus", "defend"];
  return new BattleSession(state, cards);
}

// --- In-memory socket and clock infrastructure ---

class FakeClock implements Clock {
  private nextId = 0;
  private timers = new Map<number, { at: number; fn: () => void }>();
  private elapsed = 0;
  setTimeout(fn: () => void, ms: number): number {
    const id = ++this.nextId;
    this.timers.set(id, { at: this.elapsed + ms, fn });
    return id;
  }
  now(): number {
    return this.elapsed;
  }
  /** Fires every timer whose deadline has passed, in arming order. */
  advance(ms: number): void {
    this.elapsed += ms;
    for (const [id, timer] of [...this.timers]) {
      if (timer.at <= this.elapsed) {
        this.timers.delete(id);
        timer.fn();
      }
    }
  }
}

class FakeSocket implements RoomSocket {
  readonly sent: ServerMsg[] = [];
  closeCode: number | null = null;
  send(data: string): void {
    this.sent.push(JSON.parse(data) as ServerMsg);
  }
  close(code?: number): void {
    this.closeCode = code ?? null;
  }
  of(type: ServerMsg["t"]): ServerMsg[] {
    return this.sent.filter((message) => message.t === type);
  }
  last(type: ServerMsg["t"]): ServerMsg {
    const found = this.of(type);
    assert.ok(found.length > 0, `socket received no ${type} message`);
    return found.at(-1)!;
  }
  updates(): Array<Extract<ServerMsg, { t: "update" }>> {
    return this.of("update") as Array<Extract<ServerMsg, { t: "update" }>>;
  }
  room(): Extract<ServerMsg, { t: "room_state" }> {
    return this.last("room_state") as Extract<ServerMsg, { t: "room_state" }>;
  }
}

type Update = Extract<ServerMsg, { t: "update" }>;

interface RuntimeFixture {
  runtime: RoomRuntime;
  clock: FakeClock;
}

/** Deterministic runtime: fixed seed, stable ids, injectable clock. */
function makeRuntime(clock: FakeClock, seed = 4242): RuntimeFixture {
  let counter = 0;
  const runtime = new RoomRuntime({
    catalog: testCatalog,
    clock,
    seed: () => seed,
    token: () => `token-${++counter}-0000000000000000`,
    roomId: () => `room-${++counter}`,
    sessionFor: (specs, sessionSeed) => makeInjectedSession(specs, sessionSeed),
  });
  return { runtime, clock };
}

/** A player's socket with an established session; returns its credential. */
function establish(
  runtime: RoomRuntime,
  socket: FakeSocket,
  displayName: string,
): string {
  runtime.handleMessage(socket, { t: "session_establish", displayName });
  return (
    socket.last("session_established") as Extract<
      ServerMsg,
      { t: "session_established" }
    >
  ).credential;
}

/** The host creates a room for the mode and returns its id. */
function openRoom(runtime: RoomRuntime, host: FakeSocket, mode: Mode): string {
  runtime.handleMessage(host, { t: "create_room", mode });
  return host.room().roomId;
}

/** Every seat readies, then the host starts. */
function readyAndStart(
  runtime: RoomRuntime,
  host: FakeSocket,
  ...others: FakeSocket[]
): void {
  for (const socket of [host, ...others])
    runtime.handleMessage(socket, { t: "set_ready", ready: true });
  runtime.handleMessage(host, { t: "start" });
}

/** A solo pve battle started through the lobby; returns the socket and its credential. */
function soloBattle(runtime: RoomRuntime): {
  socket: FakeSocket;
  credential: string;
} {
  const socket = new FakeSocket();
  const credential = establish(runtime, socket, "Solo");
  openRoom(runtime, socket, "pve");
  readyAndStart(runtime, socket);
  return { socket, credential };
}

/** A reload: a fresh socket resumes the session and is re-seated. */
function resume(runtime: RoomRuntime, credential: string): FakeSocket {
  const socket = new FakeSocket();
  runtime.handleMessage(socket, { t: "session_resume", credential });
  return socket;
}

/** Submits one intent for a seat. */
function submit(
  runtime: RoomRuntime,
  socket: FakeSocket,
  seq: number,
  intent: Intent,
): void {
  runtime.handleMessage(socket, { t: "intent", seq, intent });
}

/** True when the view rests on a living human's MAIN turn.
 *  Re-declared wire-shaped on purpose: tests assert external behavior only,
 *  so they parse the JSON the runtime sends rather than import the module's
 *  internal helper. */
function isHumanTurn(view: Update["view"]): boolean {
  const typed = view as {
    phase: string;
    activeIndex: number;
    combatants: Array<{ alive: boolean; controller: string }>;
  };
  const active = typed.combatants[typed.activeIndex];
  return (
    typed.phase === "MAIN" &&
    !!active &&
    active.alive &&
    active.controller === "human"
  );
}

/** Picks any playable action from a seat's own latest update, else END_TURN. */
function nextIntent(update: Update): Intent {
  const actions = (
    update.validActions as Array<{
      cardIndex: number;
      availableRows: CardRow[];
      targetIndices: Record<CardRow, number[]>;
    }>
  ).filter((action) => action.availableRows.length > 0);
  const action = actions[0];
  if (!action) return { kind: "END_TURN" };
  return {
    kind: "PLAY_CARD",
    cardIndex: action.cardIndex,
    row: action.availableRows[0]!,
    ...(action.targetIndices[action.availableRows[0]!].length > 0
      ? { targetIndex: action.targetIndices[action.availableRows[0]!][0] }
      : {}),
  };
}

interface DriveResult {
  /** Every accepted human intent, in submission order (the replay log). */
  log: Array<{ combatantIndex: number; intent: Intent }>;
  /** Events of every broadcast mutation, in broadcast order. */
  eventStream: BattleEvent[][];
  finalUpdate: Update;
}

/**
 * Drives a single-human room from its current update to battle completion:
 * the active seat plays whatever the server marks valid each turn, then ends
 * the turn. No clock advancement happens, so the turn timer never fires;
 * every intent is a deliberate submission.
 */
function driveToCompletion(
  runtime: RoomRuntime,
  socket: FakeSocket,
  seat: number,
  startSeq = 1,
): DriveResult {
  const log: Array<{ combatantIndex: number; intent: Intent }> = [];
  const eventStream: BattleEvent[][] = [];
  let seq = startSeq;
  for (let step = 0; step < 500; step++) {
    const latest = socket.updates().at(-1)!;
    const view = latest.view as { phase: string; winnerTeam: number | null };
    if (view.phase === "BATTLE_OVER") {
      return { log, eventStream, finalUpdate: latest };
    }
    assert.ok(
      isHumanTurn(latest.view),
      "the active seat must hold a human turn to drive",
    );
    const intent = nextIntent(latest);
    const before = socket.updates().length;
    submit(runtime, socket, ++seq, intent);
    const after = socket.updates();
    assert.equal(
      after.length,
      before + 1,
      "an accepted intent always broadcasts one update",
    );
    assert.equal(
      after.at(-1)!.ackSeq,
      seq,
      "the submitting seat is acknowledged",
    );
    log.push({ combatantIndex: seat, intent });
    eventStream.push(after.at(-1)!.events as BattleEvent[]);
  }
  assert.fail("battle did not complete within 500 mutations");
}

// --- Scenario 1: PvE — lobby start, intent + AI response, reload, timer expiry, win, rematch ---

test("integrated PvE room: lobby start through a win, back to the lobby, and a rematch", () => {
  const clock = new FakeClock();
  const { runtime } = makeRuntime(clock);
  const { socket, credential } = soloBattle(runtime);

  // Initial update: seat 0, opening events.
  assert.equal(socket.room().you, 0);
  assert.equal(socket.room().status, "in_battle");
  const initial = socket.updates()[0]!;
  assert.ok(
    (initial.events as BattleEvent[]).length > 0,
    "initial update carries opening events",
  );
  assert.equal(initial.ackSeq, null);

  // Intent submission: ack to the seat, armed timer, AI response in the same mutation.
  submit(runtime, socket, 1, nextIntent(initial));
  const intentUpdate = socket.updates().at(-1)!;
  assert.equal(intentUpdate.ackSeq, 1, "the submitting seat is acknowledged");
  // AI response: the AI turn resolves in the same mutation that follows END_TURN.
  submit(runtime, socket, 2, { kind: "END_TURN" });
  const afterEnd = socket.updates().at(-1)!;
  const aiEvents = afterEnd.events as BattleEvent[];
  assert.ok(
    aiEvents.some(
      (event) => event.type === "DamageDealt" && event.sourceIndex === 1,
    ),
    "the AI response resolves inside the same authoritative mutation",
  );
  assert.equal(
    typeof intentUpdate.turnMsRemaining,
    "number",
    "the human turn timer is armed",
  );

  // Reload: resuming the session re-seats the socket with a complete no-event snapshot.
  runtime.disconnect(socket);
  const reconnected = resume(runtime, credential);
  assert.equal(reconnected.room().you, 0);
  const snapshot = reconnected.updates().at(-1)!;
  assert.equal(
    snapshot.events.length,
    0,
    "reconnect snapshots replay no events",
  );
  assert.deepEqual(
    snapshot.view,
    afterEnd.view,
    "the snapshot is the complete current view",
  );
  assert.equal(
    typeof snapshot.turnMsRemaining,
    "number",
    "the armed timer survives reconnect",
  );

  // Timer expiry: 60 seconds on the same turn auto-submits END_TURN.
  const turnBefore = (snapshot.view as { turnNumber: number }).turnNumber;
  clock.advance(60_000);
  const timerUpdate = reconnected.updates().at(-1)!;
  assert.notEqual(timerUpdate, snapshot, "timer expiry produced a new update");
  assert.equal(
    timerUpdate.ackSeq,
    null,
    "timer expiry is not a client acknowledgement",
  );
  assert.ok(
    (timerUpdate.view as { turnNumber: number }).turnNumber > turnBefore,
    "timer expiry advanced the turn",
  );

  // Drive the rest of the battle to completion.
  const result = driveToCompletion(runtime, reconnected, 0, 2);
  assert.ok(result.log.length > 0, "the human intent log is non-empty");
  const finalUpdate = reconnected.updates().at(-1)!;
  assert.equal((finalUpdate.view as { phase: string }).phase, "BATTLE_OVER");
  assert.notEqual(
    (finalUpdate.view as { winnerTeam: number | null }).winnerTeam,
    null,
    "the battle reaches a winner",
  );
  assert.deepEqual(
    finalUpdate.validActions,
    [],
    "no actions are valid once the battle is over",
  );

  // Redaction: the AI seat's drawn card ids never reach the human socket.
  const allEvents = reconnected
    .updates()
    .flatMap((update) => update.events as BattleEvent[]);
  const aiDraws = allEvents.filter(
    (event) => event.type === "CardsDrawn" && event.combatantIndex !== 0,
  );
  assert.ok(
    aiDraws.length > 0,
    "the AI did draw during the battle (non-vacuous redaction check)",
  );
  for (const draw of aiDraws)
    assert.equal(
      (draw as Extract<BattleEvent, { type: "CardsDrawn" }>).cardIds,
      null,
      "AI draws are redacted for the human seat",
    );
  const ownDraws = allEvents.filter(
    (event) => event.type === "CardsDrawn" && event.combatantIndex === 0,
  );
  assert.ok(
    ownDraws.every((draw) =>
      Array.isArray(
        (draw as Extract<BattleEvent, { type: "CardsDrawn" }>).cardIds,
      ),
    ),
    "own draws keep their card ids",
  );

  // Battle end: right after the final update the room is back in its lobby,
  // seat and deck kept, ready cleared, and the result recorded.
  const back = reconnected.room();
  assert.equal(
    reconnected.sent.at(-1)!.t,
    "room_state",
    "the lobby snapshot follows the final update",
  );
  assert.equal(back.status, "lobby");
  assert.deepEqual(back.lastResult, {
    kind: "won",
    winnerTeam: (finalUpdate.view as { winnerTeam: number }).winnerTeam,
  });
  assert.deepEqual(
    back.seats.map((seat) => [seat.deckId, seat.ready]),
    [
      ["brawl", false],
      ["ai_cast", false],
    ],
  );

  // Rematch: one ready and one start deal a fresh battle.
  readyAndStart(runtime, reconnected);
  assert.equal(reconnected.room().lastResult, null);
  const rematch = reconnected.updates().at(-1)!;
  assert.equal(
    (rematch.view as { turnNumber: number; phase: string }).turnNumber,
    1,
  );
  assert.equal((rematch.view as { phase: string }).phase, "MAIN");
});

// --- Scenario 2: two humans — create, join, pick decks, start, acks, private rejection, reload, redaction ---

test("integrated two-human room: lobby through per-seat updates, acks, private rejection, redaction", () => {
  const clock = new FakeClock();
  const { runtime } = makeRuntime(clock, 777);
  const seat0 = new FakeSocket();
  const seat1 = new FakeSocket();
  const browser = new FakeSocket();
  establish(runtime, seat0, "Ann");
  const seat1Credential = establish(runtime, seat1, "Bo");
  establish(runtime, browser, "Cy");
  const roomId = openRoom(runtime, seat0, "coop");
  assert.deepEqual(
    (browser.last("room_list") as Extract<ServerMsg, { t: "room_list" }>).rooms,
    [
      {
        roomId,
        mode: "coop",
        status: "lobby",
        hostName: "Ann",
        seatsFilled: 1,
        seatsTotal: 2,
      },
    ],
    "browsers see the new room",
  );
  runtime.handleMessage(seat1, { t: "join_room", roomId });
  assert.equal(seat1.room().you, 1);

  // Deck picks: each human picks their own, the host overrides the AI seat.
  runtime.handleMessage(seat1, { t: "select_deck", deckId: "shared_skirmish" });
  runtime.handleMessage(seat0, {
    t: "set_ai_deck",
    seat: 2,
    deckId: "player_starter",
  });
  assert.deepEqual(
    seat0.room().seats.map((seat) => seat.deckId),
    ["brawl", "shared_skirmish", "player_starter"],
  );
  runtime.handleMessage(seat0, { t: "start" });
  assert.equal(
    seat0.updates().length,
    0,
    "no battle before every human seat is ready",
  );

  readyAndStart(runtime, seat0, seat1);
  const initial0 = seat0.updates()[0]!;
  const initial1 = seat1.updates()[0]!;
  assert.notDeepEqual(
    initial0,
    initial1,
    "each seat receives its own per-seat update",
  );
  const hands0 = (
    initial0.view as { combatants: Array<{ hand: string[] | null }> }
  ).combatants;
  assert.ok(
    hands0[0]!.hand !== null && hands0[1]!.hand === null,
    "seat 0 sees only its own hand",
  );
  const hands1 = (
    initial1.view as { combatants: Array<{ hand: string[] | null }> }
  ).combatants;
  assert.ok(
    hands1[0]!.hand === null && hands1[1]!.hand !== null,
    "seat 1 sees only its own hand",
  );
  // The chosen decks were dealt: only seat 0 drew its turn-1 draw (4) at creation; the others' decks are whole.
  const counts = (
    initial0.view as { combatants: Array<{ deckCount: number }> }
  ).combatants.map((c) => c.deckCount);
  assert.deepEqual(counts, [brawl.length - 4, 6, 6]);

  // Acknowledgement is private to the submitting seat.
  const activeIsSeat0 =
    (initial0.view as { activeIndex: number }).activeIndex === 0;
  const submitter = activeIsSeat0 ? seat0 : seat1;
  const observer = activeIsSeat0 ? seat1 : seat0;
  const intent = nextIntent(activeIsSeat0 ? initial0 : initial1);
  assert.ok(intent.kind === "PLAY_CARD", "the active seat has a playable card");
  submit(runtime, submitter, 1, intent);
  const acked = submitter.updates().at(-1)!;
  assert.equal(acked.ackSeq, 1, "only the submitting seat is acknowledged");
  assert.equal(
    observer.updates().at(-1)!.ackSeq,
    null,
    "the observer is not acknowledged",
  );

  // Private rejection: the wrong seat's intent is rejected and mutates nothing.
  const other = activeIsSeat0 ? seat1 : seat0;
  const viewBefore = other.updates().at(-1)!.view;
  const updatesBefore = other.updates().length;
  submit(runtime, other, 1, { kind: "END_TURN" });
  const rejection = other.last("rejected") as Extract<
    ServerMsg,
    { t: "rejected" }
  >;
  assert.equal(rejection.seq, 1);
  assert.equal(rejection.reason, "out_of_turn");
  assert.deepEqual(
    other.updates().at(-1)!.view,
    viewBefore,
    "a rejected intent never mutates the battle",
  );
  assert.equal(
    observer.updates().length,
    updatesBefore,
    "the rejecting seat emits no broadcast",
  );

  // A reload restores the seat with a snapshot and the same redaction rules.
  runtime.disconnect(other);
  const rejoined = resume(
    runtime,
    other === seat1
      ? seat1Credential
      : (
          seat0.last("session_established") as Extract<
            ServerMsg,
            { t: "session_established" }
          >
        ).credential,
  );
  const snapshot = rejoined.updates().at(-1)!;
  assert.equal(
    snapshot.events.length,
    0,
    "reconnect snapshots replay no events",
  );
  const snapshotHands = (
    snapshot.view as { combatants: Array<{ hand: string[] | null }> }
  ).combatants;
  const seatIndex = activeIsSeat0 ? 1 : 0;
  assert.ok(
    snapshotHands[seatIndex]!.hand !== null,
    "the restored seat sees its own hand",
  );
  assert.ok(
    snapshotHands[1 - seatIndex]!.hand === null,
    "the other hand stays redacted",
  );

  // Draw redaction holds across every update each seat has received.
  for (const [socket, seat] of [
    [seat0, 0],
    [seat1, 1],
    [rejoined, seatIndex],
  ] as const) {
    for (const update of socket.updates()) {
      for (const event of update.events as BattleEvent[]) {
        if (event.type === "CardsDrawn" && event.combatantIndex !== seat) {
          assert.equal(
            event.cardIds,
            null,
            "other seats never see drawn card ids",
          );
        }
      }
    }
  }
});

// --- Scenario 3: client presentation — reconnect snapshots commit immediately, batches animate before committing ---

test("client animator over integrated updates: batches animate before committing, snapshots commit immediately", () => {
  const clock = new FakeClock();
  const { runtime } = makeRuntime(clock, 999);
  const { socket, credential } = soloBattle(runtime);

  const batchUpdate = socket.updates()[0] as unknown as BatchUpdate;
  assert.ok(
    batchUpdate.events.length > 0,
    "the initial update is a playable batch",
  );

  const timers: Array<{ fn: () => void; at: number } | undefined> = [];
  let nowMs = 0;
  const commits: unknown[] = [];
  const locks: boolean[] = [];
  const played: Array<{ index: number; batchIndex: number }> = [];
  const animator = new EventBatchAnimator({
    clock: {
      schedule(fn: () => void, delayMs: number): number {
        timers.push({ fn, at: nowMs + delayMs });
        return timers.length;
      },
      cancel(id: number): void {
        timers[id - 1] = undefined;
      },
    },
    eventMs: () => 40,
    onEventPlayed: (playedEvent) =>
      played.push({
        index: playedEvent.index,
        batchIndex: playedEvent.batchIndex,
      }),
    onCommit: (commit) => commits.push(commit),
    onLockChange: (locked) => locks.push(locked),
  });

  const fireDue = (): void => {
    for (const [index, timer] of timers.entries()) {
      if (timer && timer.at <= nowMs) {
        timers[index] = undefined;
        timer.fn();
      }
    }
  };

  animator.applyUpdate(batchUpdate);
  assert.equal(
    commits.length,
    0,
    "a batched update does not commit before playback",
  );
  assert.equal(
    animator.isInputLocked(),
    true,
    "input locks while the batch animates",
  );

  const eventCount = batchUpdate.events.length;
  for (let step = 0; step <= eventCount; step++) {
    nowMs += 40;
    fireDue();
  }
  assert.deepEqual(
    played,
    batchUpdate.events.map((_, index) => ({ index, batchIndex: 0 })),
    "events play in order",
  );
  assert.equal(
    commits.length,
    1,
    "the authoritative view commits after the final event",
  );
  assert.equal(
    animator.isInputLocked(),
    false,
    "input unlocks after the batch commits",
  );

  // A REAL runtime reconnect snapshot — the exact message the reconnect path
  // sends (empty events, full view, armed timer) — commits immediately with
  // no fake animation, straight through the production reconnect flow.
  runtime.disconnect(socket);
  const reconnector = resume(runtime, credential);
  const snapshot = reconnector.updates().at(-1) as unknown as BatchUpdate;
  assert.equal(
    snapshot.events.length,
    0,
    "the reconnect snapshot replays no events",
  );
  assert.deepEqual(
    snapshot.view,
    batchUpdate.view,
    "the reconnect snapshot is the complete current view",
  );
  assert.equal(
    typeof snapshot.turnMsRemaining,
    "number",
    "the reconnect snapshot carries the armed timer",
  );
  animator.applyUpdate(snapshot);
  assert.equal(commits.length, 2, "the snapshot commits immediately");
  assert.equal(
    animator.isInputLocked(),
    false,
    "no input lock for an empty batch",
  );
  assert.deepEqual(
    commits[1],
    {
      events: snapshot.events,
      view: snapshot.view,
      validActions: snapshot.validActions,
      ackSeq: snapshot.ackSeq,
      turnMsRemaining: snapshot.turnMsRemaining,
    },
    "the committed snapshot is the complete authoritative update",
  );
});

// --- Scenario 4: deterministic replay through the complete Session-to-room flow ---

test("deterministic replay: byte-identical state and events through the Session-to-room flow", () => {
  const seed = 2024;

  /** One full room run: identical seed and identical accepted human intent log. */
  const runRoom = (): {
    events: BattleEvent[][];
    finalView: unknown;
    log: DriveResult["log"];
  } => {
    const clock = new FakeClock();
    const { runtime } = makeRuntime(clock, seed);
    const { socket } = soloBattle(runtime);
    // The opening update carries any AI turns played before the human's first (the AI may win round-1 initiative).
    const opening = socket.updates().at(-1)!.events as BattleEvent[];
    const driven = driveToCompletion(runtime, socket, 0);
    return {
      events: [opening, ...driven.eventStream],
      finalView: driven.finalUpdate.view,
      log: driven.log,
    };
  };

  const first = runRoom();
  const second = runRoom();
  assert.equal(
    first.log.length,
    second.log.length,
    "both runs accept the same intent log",
  );
  assert.deepEqual(
    first.log,
    second.log,
    "the accepted human intent log is identical",
  );
  assert.equal(
    JSON.stringify(first.events),
    JSON.stringify(second.events),
    "the room event stream is byte-identical for a fixed seed and accepted intent log",
  );
  assert.equal(
    JSON.stringify(first.finalView),
    JSON.stringify(second.finalView),
    "the final committed view is byte-identical",
  );

  // The same log replayed through the Session seam must reproduce the room's
  // stream (as the seat observes it) and state byte for byte.
  const session = makeInjectedSession("pve", seed);
  const sessionEvents: BattleEvent[] = [...session.openingEvents];
  for (const { intent } of first.log) {
    sessionEvents.push(...session.playAiTurn().events);
    const result = session.submitIntent(0, intent);
    assert.equal(
      result.rejection,
      undefined,
      "the replay log is accepted-only",
    );
    sessionEvents.push(...result.events);
  }
  sessionEvents.push(...session.playAiTurn().events);
  const roomStream = first.events.flat();
  assert.equal(
    JSON.stringify(redactEventsForViewer(sessionEvents, 0)),
    JSON.stringify(roomStream),
    "the Session replay reproduces the room broadcast stream byte for byte",
  );
  assert.equal(
    JSON.stringify(session.viewForSeat(0)),
    JSON.stringify(first.finalView),
    "the Session state reaches the same final per-seat view as the room run",
  );

  // And the recorded-log replay entry point agrees with the live session.
  const initial = createBattleFromSpecs(flatSpecs("pve"), seed, decks);
  for (const combatant of initial.combatants)
    combatant.hand = ["attack", "fire_strike", "focus", "defend"];
  // replay() prefixes its own copy of the opening events, as the room stream now does.
  const replayed = replay(initial, cards, first.log);
  assert.equal(
    JSON.stringify(redactEventsForViewer(replayed.events, 0)),
    JSON.stringify(roomStream),
    "replay() reproduces the room event stream byte for byte",
  );
  assert.equal(
    JSON.stringify(replayed.state),
    JSON.stringify(session.state),
    "replay() state is byte-identical to the live session state",
  );
});

// --- Scenario 5: abandon — a player leaves mid-battle ---

test("integrated abandon: a leaving player ends the battle for everyone, and the room refills for a new start", () => {
  const clock = new FakeClock();
  const { runtime } = makeRuntime(clock, 31);
  const host = new FakeSocket();
  const guest = new FakeSocket();
  const late = new FakeSocket();
  establish(runtime, host, "Ann");
  establish(runtime, guest, "Bo");
  establish(runtime, late, "Cy");
  const roomId = openRoom(runtime, host, "pvp");
  runtime.handleMessage(guest, { t: "join_room", roomId });
  readyAndStart(runtime, host, guest);
  submit(runtime, host, 1, { kind: "END_TURN" });

  runtime.handleMessage(guest, { t: "leave" });
  const back = host.room();
  assert.equal(back.status, "lobby");
  assert.deepEqual(back.lastResult, { kind: "abandoned" });
  assert.equal(back.seats[1]!.occupant, null);
  assert.equal(
    (guest.last("room_list") as Extract<ServerMsg, { t: "room_list" }>)
      .rooms[0]!.status,
    "lobby",
    "the leaver is browsing again",
  );

  runtime.handleMessage(late, { t: "join_room", roomId });
  readyAndStart(runtime, host, late);
  assert.equal(late.room().status, "in_battle");
  assert.equal(
    (late.updates().at(-1)!.view as { turnNumber: number }).turnNumber,
    1,
    "a fresh battle starts",
  );
});

// --- Scenario 6: architectural boundaries are preserved ---

const readSource = (path: string): string =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

test("architectural boundaries: only the server transport touches sockets, Session stays pure, Rules stay transport-free", () => {
  /** Every .ts file under a src directory, recursively. */
  const sourcesIn = (relativeDir: string): Array<[string, string]> => {
    const root = fileURLToPath(new URL(relativeDir, import.meta.url));
    const walk = (dir: string): Array<[string, string]> =>
      readFileSync === undefined
        ? []
        : readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
            const full = `${dir}/${entry.name}`;
            return entry.isDirectory()
              ? walk(full)
              : entry.name.endsWith(".ts")
                ? [[full, readFileSync(full, "utf8")]]
                : [];
          });
    return walk(root).map(([full, source]) => [
      full.replace(`${root}/`, `${relativeDir}/`),
      source,
    ]);
  };

  // The ws transport is imported only inside src/server/: scan every
  // non-transport layer wholesale instead of a hardcoded file list.
  const nonTransportSources = [
    ...sourcesIn("../src/rules"),
    ...sourcesIn("../src/session"),
    ...sourcesIn("../src/net"),
    ...sourcesIn("../src/client"),
  ];
  for (const [path, source] of nonTransportSources) {
    assert.ok(
      !/\bfrom\s+['"]ws['"]/.test(source),
      `${path} must not import the ws transport`,
    );
  }
  // Rules, Session, and the wire protocol stay free of sockets and timers.
  // The browser client is excluded: reconnect backoff uses window timers by design.
  for (const [path, source] of nonTransportSources.filter(
    ([path]) => !path.startsWith("../src/client/"),
  )) {
    assert.ok(
      !/WebSocket|setTimeout|setInterval|Date\.now|performance\.now/.test(
        source,
      ),
      `${path} must stay socket- and timer-free`,
    );
  }
  // The client imports only rules/session *types*; never rules behaviour it
  // could use to simulate the battle locally.
  for (const [path, source] of nonTransportSources.filter(([path]) =>
    path.startsWith("../src/client/"),
  )) {
    assert.ok(
      !/from\s+['"].*\/rules\/(resolve|battle|enemy-policy|valid-actions|rng)\.js/.test(
        source,
      ),
      `${path} must not import rules behaviour`,
    );
  }
  // The room runtime remains the lifecycle owner and routes through the Session seam.
  const roomRuntime = readSource("../src/server/room-runtime.ts");
  assert.ok(
    roomRuntime.includes("class RoomRuntime"),
    "the room runtime module exists",
  );
  assert.ok(
    roomRuntime.includes("submitIntent"),
    "the room runtime routes through the Session seam",
  );
  assert.ok(
    !roomRuntime.includes("from '../rules/resolve.js'"),
    "the room runtime never calls Rules directly",
  );
});

test("the verify workflow covers the integrated runtime and presentation tests", () => {
  const pkg = JSON.parse(
    readFileSync(
      fileURLToPath(new URL("../package.json", import.meta.url)),
      "utf8",
    ),
  ) as { scripts: Record<string, string> };
  const verify = pkg.scripts["verify"]!;
  assert.ok(
    verify.includes("npm run test"),
    "verify runs the root test suite (test/**/*.test.ts)",
  );
  assert.ok(
    verify.includes("lint") &&
      verify.includes("build") &&
      verify.includes("build:client"),
    "verify type-checks, lints, and production-builds",
  );
  assert.ok(verify.includes("cms"), "verify covers the editor checks");
});
