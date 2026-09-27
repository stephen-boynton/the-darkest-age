Status: ready-for-agent

# Turn Lifecycle Hooks and Status Behaviours

## Problem Statement

What happens when the turn passes from one combatant to the next is hard to see and hard to extend.

**Turn changes are one hand-written chain.** The rules engine runs these steps inline, in a fixed order:

1. expire synergy slots;
2. refill energy;
3. emit TurnStarted;
4. tick statuses;
5. deal a hand if it is empty;
6. fizzle broken combos;
7. check for battle completion.

Every new turn-boundary behaviour means editing that chain. The synergy conditions spec is about to add two more: moving the defended flag over, and firing the fallback on expiry.

**Statuses work three different ways:**
- Poison damage is a special-case branch inside the status tick.
- Strength and frail are special-cased lookups inside effect resolution.
- Each status carries an `activated` flag that is written but never read.

Adding a status such as regen, burn or thorns means touching several unrelated places.

**Block never resets.** Block gained from Defend or a team shield stays for the rest of the battle, so defending adds up without limit. In games of this kind, block normally lasts until your next turn.

## Solution

**Turn lifecycle.** Turn changes become named lifecycle phases, each an ordered list of steps that runs synchronously inside the rules engine. They run in this order:

1. **Turn end**, for the combatant whose turn is ending.
2. **Turn boundary**, which includes synergy expiry.
3. The TurnStarted event.
4. **Turn start**, for the combatant whose turn is beginning.
5. **After each phase**: combo fizzle cleanup and the battle-completion check.

A new turn-boundary behaviour is one new step in the right list.

**Status behaviours.** Statuses are defined in a behaviour table keyed by status kind. Each kind declares only the hooks it needs:
- **Poison** deals its damage on the owner's turn start.
- **Strength** raises outgoing damage.
- **Frail** lowers block gained.

A new status is one table entry plus its tests.

**Block reset.** Block resets to zero at the start of its owner's turn. Block gained on your turn, or given by an ally's team shield, protects you through everyone else's turns until yours comes round again.

Behaviour stays deterministic and replayable. The event log for any existing battle is unchanged except where block now resets.

## User Stories

1. As a player, I want my block to clear at the start of my turn, so that defending protects me for one round instead of piling up for the whole battle.
2. As a player, I want block I gain on my turn to last through every other combatant's turn, so that Defend protects me from the attacks it's meant to stop.
3. As a co-op player, I want block from my ally's team shield to last until my own next turn, so that the shield covers me through the enemies' turns.
4. As a player, I want poison to keep ignoring block, so that clearing block doesn't change how poison works.
5. As a player, I want poison to tick at the start of my turn, for its full duration, and then wear off, so that poison behaves as it does today.
6. As a player, I want poison applied this turn never to tick on the turn it was applied, so that its timing stays predictable.
7. As a player, I want strength to keep raising my damage and frail to keep lowering my block, so that existing cards behave the same.
8. As a player, I want a combatant killed by a turn-start effect to take no further turn-start actions (such as being dealt a hand), so that a dead combatant never acts.
9. As a player, I want the battle to end immediately when a turn-start effect kills the last member of a team, so that victory is never delayed.
10. As a card designer, I want to add a new status by describing when it triggers and what it modifies, so that new statuses don't need engine changes.
11. As a card designer, I want statuses to be able to trigger at the end of their owner's turn, so that effects like burn can be designed.
12. As a developer, I want the turn-change sequence to be visible as ordered lists of named steps, so that I can see what happens and in what order without reading the whole rules engine.
13. As a developer, I want a new turn-boundary behaviour to be one new step in one list, so that features like the synergy spec's defended flag and fallback-on-expiry slot in cleanly.
14. As a developer, I want status behaviour defined in code tables and never stored in state, so that battle state stays plain, cloneable data that can be sent to clients.
15. As a developer, I want hooks to run in a fixed, synchronous order, so that replays stay deterministic and chain reactions stay explicit.
16. As a developer, I want the unused `activated` status flag removed, so that status state holds only data that affects behaviour.
17. As a replay consumer, I want existing battles to produce the same event sequence apart from block now resetting, so that the refactor is provably behaviour-preserving.

## Implementation Decisions

- **No event bus.** Lifecycle hooks are synchronous, fixed-order steps inside the pure rules engine, not a subscribe/emit bus:
  - Determinism: replay depends on the same inputs always producing the same event sequence.
  - Explicit chains: chains such as damage → death → completion stay explicit and testable.
  - Plain state: battle state stays structured-cloneable data, so no closures are stored in it.
  - Visibility: ordering is readable in one place.
- **Phases.** When the turn advances from the outgoing combatant to the incoming one, the phases run in this order:
  1. **Turn end** (outgoing combatant): run the `onTurnEnd` status hooks.
  2. **Turn boundary**: synergy slot expiry, unchanged from today.
  3. **TurnStarted** event.
  4. **Turn start** (incoming combatant):
     1. refill energy;
     2. reset block;
     3. run `onTurnStart` status hooks;
     4. count down status durations and remove expired statuses;
     5. deal a hand if it is empty.
  5. **After the phases**: combo fizzle, then the battle-completion check.
- **Death during turn start.** If the incoming combatant dies during turn start, the rest of their turn-start steps are skipped. This generalises today's alive guard on dealing an empty hand.
- **Event order is preserved.** Energy refill moves after TurnStarted, but it emits no event, so the event log is unchanged. Block reset emits no event either; the client sees the new value in the state it receives.
- **Status behaviour table.** A single table maps each status kind to a behaviour with these optional hooks:
  - `onTurnStart(owner, status)`: effects when the owner's turn starts.
  - `onTurnEnd(owner, status)`: effects when the owner's turn ends.
  - `modifyOutgoingDamage(amount, status)`: adjusts damage the owner deals.
  - `modifyBlockGain(amount, status)`: adjusts block the owner gains.
- **Initial table entries:**
  - **Poison**: on turn start, loses HP equal to its amount, bypassing block. Emits DamageDealt sourced from and targeting the owner, and can kill.
  - **Strength**: adds its amount to outgoing damage.
  - **Frail**: subtracts its amount from block gained.
  - Damage and block amounts stay clamped at zero after modifiers.
- **Statuses no longer special-cased.** Effect resolution applies modifiers through the table; the status tick runs hooks through the table. Neither names individual status kinds any more.
- **Status state.** The `activated` flag is removed from status state and the session view, leaving `{ amount, duration }`. Poison's "never ticks on the turn it was applied" guarantee comes from phase timing, and a test pins it.
- **Test seam.** The step that runs status hooks takes the behaviour table as a parameter, with the real table as the default. That lets `onTurnEnd` be exercised before any shipped status uses it.

## Testing Decisions

- **Tests check observable behaviour only:** resulting battle state and emitted events, driven through the rules engine from hand-built states. Nothing asserts on internal step lists or the table's internals, except where a stub table is injected to exercise `onTurnEnd`.
- **Existing tests are the safety net.** The status-effects, turn-flow, combo, combo-fizzle, synergy-slots and replay tests must stay green. The only changes allowed are removing `activated` from fixtures and updating block expectations affected by the reset.
- **New coverage:**
  - Block clears at its owner's turn start and not at anyone else's.
  - Ally-shield block lasts until the recipient's turn.
  - Poison still bypasses block after the reset.
  - A turn-start death skips dealing a hand and ends the battle.
  - `onTurnEnd` hooks fire for the outgoing combatant only.
  - Strength and frail keep modifying damage and block.
- **Prior art:** the status-effects, turn-flow and replay tests.

## Out of Scope

- New statuses such as regen, burn or thorns.
- A BlockCleared event or block-clear animation.
- Hooks beyond turn lifecycle (card played, damage taken, death) and a start-of-round hook.
- Any change to synergy expiry timing.

## Further Notes

- This work lands before the synergy conditions spec (`.scratch/synergy-conditions-and-combos/spec.md`). That spec's work fits these phases:
  - Moving the defended flag at turn start becomes a turn-start step.
  - Fallback-on-expiry lives in the turn-boundary expiry step.
  - Its damage-all effect uses the outgoing-damage modifier.
- Balance note: with block resetting, Defend is weaker than it has been in playtests so far. Card numbers may need tuning afterwards.
