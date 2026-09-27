# 02: Health bars and block drop as each hit lands

**What to build:** Each `DamageDealt` event moves its target's combatant panel as it plays, not only when the batch commits. The HP bar slides down by the HP lost, the "HP x/y" text shows the new value, and the block count drops by the block consumed. All of this happens in step with that hit's damage float and panel shake. A multi-hit turn steps the bar down once per hit. Poison ticks move the bar the same way card damage does. A fully blocked hit lowers only the block. HP and block never go below 0. The player's panel, allies' panels and enemies' panels all react.

- **View-model transition:** a new pure transition applies a played event to the current combatant panels. For `DamageDealt` it lowers the panel found by `targetIndex`: `hp` by `amount` and `block` by `blocked`, each clamped at 0. Any other event, or a target with no panel (dead, or beyond the drawn enemy slots), returns the **same panels reference**. This matches the convention of the existing last-played-card transition, so the screen can skip redrawing.
- **Battle screen:** when an event plays, the screen applies the transition to its current panels. If they changed, it stores them and asks the stage to redraw panels **before** it emits floats and panel reactions. The stage rebuilds panel groups on redraw, and floats and reactions attach to those groups.
- **Commit stays authoritative:** commit recomputes panels from the authoritative view as it does today. Heals, energy, statuses, deck and discard counts, and the removal of dead combatants' panels stay commit-time only. The stage's bar tween already slides from the last-drawn value, so commit doesn't move a bar that is already at the committed value.
- **Unchanged:** the battle stage, the event-batch animator's timing, input locking and commit sequence, and reconnect snapshots (empty batches still commit immediately with no animation). The event log keeps recording every event.

**Blocked by:** 01 (Damage float shows the HP actually lost). Its screen tests assert the float and the panel values together.

**Status:** done — awaiting manual LAN playtest

- [x] View-model tests: `DamageDealt` lowers the target's HP and block; HP and block clamp at 0; an unknown target and a non-damage event each return the same panels reference
- [x] Battle-screen test (fake stage): after a commit, a played `DamageDealt` makes the stage draw panels with the target's lowered HP and block, before any further commit
- [x] Battle-screen test: the damage float is still requested after the panel redraw, which proves the redraw-then-effects ordering
- [x] Battle-screen test: several hits in sequence lower HP cumulatively
- [x] Battle-screen test: a `CardPlayed` event does not redraw panels
- [x] Battle-screen test: HP in the drawn panel never goes below 0
- [x] Battle-screen test: a later commit draws the authoritative values
- [x] No stage or animator changes, and no Konva tests (per the Konva rendering ADR)
- [ ] Manually verified on the LAN playtest client that bars step down per hit during a multi-hit enemy turn
