Status: ready-for-agent

# Health Bars Update as Damage Lands

## Problem Statement

During a battle, combatant panels only change when the event-batch animator commits a batch, after its last event has played. An attacker's turn arrives as one batch. The player sees each hit's damage float and panel shake, but the HP bar, the HP text and the block count don't move until the whole turn has finished. When several hits land in a row, the bars stay put while the hits play and then drop all at once. The player can't tell which hit did what, and the panel shows old HP while the hits are visibly landing.

The damage float also disagrees with the rules about how much HP was lost. The rules emit `DamageDealt` with `amount` already net of block (the HP actually lost) and `blocked` as the block that absorbed the rest. The float subtracts `blocked` from `amount` a second time. For example, 7 damage into 2 block floats `-3` although the target lost 5 HP. Once the bar moves per hit, the float and the bar would visibly disagree.

## Solution

Each `DamageDealt` event moves its target's panel as it plays. The HP bar slides down by the HP lost, the HP text shows the new value, and the block count drops by the block consumed, in step with that hit's damage float and shake. Several hits in one turn step the bar down one at a time. The batch commit still sets the authoritative state, and it normally matches what the player already sees, so nothing moves a second time. The damage float shows the HP actually lost, and shows "blocked" only when block absorbed the whole hit.

## User Stories

1. As a player, I want an enemy's HP bar to drop the moment my attack hits it, so that I can see my card's effect right away.
2. As a player, I want my own HP bar to drop as each enemy hit lands, so that I can follow how much damage I'm taking during the enemy's turn.
3. As a player, I want a multi-hit turn to step the HP bar down once per hit, so that I can tell how much each hit did.
4. As a player, I want the HP bar to slide to its new value, not jump, so that the change is easy to follow.
5. As a player, I want the "HP x/y" text on a panel to change with the bar, so that the number and the bar always agree.
6. As a player, I want a panel's block count to drop by the amount a hit absorbed, as the hit lands, so that I can see my block being used up.
7. As a player, I want a hit that block fully absorbed to leave the HP bar where it is and only lower the block, so that I can see that my block protected me.
8. As a player, I want the damage float to show the HP actually lost, so that the float, the bar and the HP text all tell the same story.
9. As a player, I want a fully blocked hit to float "blocked", so that I know the hit landed but did no HP damage.
10. As a player, I want the float and panel shake to still play on the updated panel, so that the per-hit feedback I have today is not lost.
11. As a player, I want poison damage at the start of a turn to lower the HP bar as it ticks, so that status damage looks the same as card damage.
12. As a player, I want the HP bar to stop at empty and never show a negative value, so that the panel stays readable when a combatant is killed.
13. As a co-op player, I want my ally's panel to react to hits in real time too, so that I can follow the whole team's state during an enemy turn.
14. As a player, I want the board to settle to the server's authoritative state when the batch commits, so that anything the events don't describe (such as heals, energy or a dead combatant's panel going away) still ends up correct.
15. As a player, I want the commit not to replay a bar movement I've already seen, so that bars don't slide twice for one hit.
16. As a player who reconnects, I want a resumed battle's snapshot to draw the panels straight away with no fake animation, so that reconnecting behaves as it does today.
17. As a player, I want non-damage events (card played, cards drawn, turn started) to leave the panels alone, so that panels only change when something actually changed them.
18. As a player, I want the event log to keep recording each event as it does today, so that I can still review the turn.
19. As a player, I want input to stay locked while the batch animates, as it does today, so that panels updating early don't let me act on a half-played turn.
20. As a developer, I want the per-event panel change to be plain data from the view-model, so that it can be tested without a canvas.

## Implementation Decisions

- **Battle view-model** gets one new pure transition that applies a played event to the current combatant panels. For `DamageDealt` it lowers the target panel's (found by `targetIndex`) `hp` by `amount` and its `block` by `blocked`, each clamped at 0. Any other event, or a target with no panel (dead, or beyond the drawn enemy slots), returns the same panels reference, not a copy. This follows the existing convention of the played-event history transition for the center play area: "unchanged" returns the same reference, so the screen can skip redrawing.
- **Rules semantics are the contract.** `DamageDealt.amount` is the HP lost after block, and `DamageDealt.blocked` is the block consumed. This holds for both card damage and the poison status behaviour. The rules and the event shape do not change.
- **Battle screen**: when an event plays, the screen applies the new transition to its current view-model panels. If the panels changed, it stores them and asks the stage to redraw them. This happens **before** visual effects (float and panel reaction) are emitted, because the stage rebuilds panel groups when it redraws panels, and floats and reactions attach to those groups.
- **Battle stage is unchanged.** Its panel redraw already slides each bar from the values it last drew to the new ones, and that tween is shorter than the animator's per-event window. So a mid-batch redraw animates each hit on its own, and the commit's redraw doesn't move a bar that is already at the committed value.
- **Commit stays authoritative.** Commit recomputes the panels from the authoritative view as it does today, replacing the updates applied during the batch. Heals (which emit no event), energy, statuses, deck and discard counts, and removing dead combatants' panels all stay commit-time only.
- **Event-batch animator is unchanged.** Its timing, locking and commit sequence stay as they are. Empty batches (reconnect snapshots) still commit immediately without playing events.
- **Damage float fix**: the visual-effect computation floats `-amount` for a `DamageDealt` with a positive `amount`. It floats "blocked" when `amount` is 0 and `blocked` is positive. It no longer subtracts `blocked` from `amount`. Other amount-carrying events keep their `+amount` effect float.

## Testing Decisions

- A good test drives a public entry point and checks what the player would see (the panel data handed to the stage, and the floats requested), never private state or how many times an internal helper ran.
- **Primary seam: the battle screen with a fake stage.** It is the highest existing seam that covers the behaviour end to end: authoritative commit, then played events, then what the stage is told to draw. Tests there cover:
  - after a commit, a played `DamageDealt` makes the stage draw panels with the target's lowered HP and block, before any further commit;
  - the damage float is still requested for that event after the panel redraw (the fake stage clears floats when panels are redrawn, which catches the ordering requirement);
  - several hits in sequence lower HP cumulatively;
  - non-damage events (e.g. `CardPlayed`) do not redraw panels;
  - HP never goes below 0 in the drawn panel;
  - a later commit draws the authoritative values.
  - Prior art: the existing battle-screen tests that already play `DamageDealt` and `CardPlayed` events through the screen and inspect the fake stage's recorded panels and floats.
- **Supporting coverage in the battle view-model tests** for the pure transition's edge cases (unknown target, same reference for unaffected events, clamping) and for the corrected float text (net amount; "blocked" only on a zero-HP-loss hit). Prior art: the existing visual-effect and last-played-card tests in the view-model suite.
- Existing expectations built on the double-subtracted float value (e.g. `amount: 7, blocked: 2` floating `-5`) are updated to the corrected semantics.
- No Konva/stage tests. Stage rendering is outside the automated suite, per the Konva rendering ADR.

## Out of Scope

- Updating HP on heals mid-batch. Heals emit no event, and adding one is a rules change.
- Updating energy, statuses, deck or discard counts, or the synergy strip mid-batch.
- Removing a dead combatant's panel when `ActorDied` plays. It still disappears at commit.
- Changing `BlockGained` handling beyond its existing float. Block gains still reach the block count at commit.
- Changing the animator's per-event timing, the bar tween duration, or any server/protocol behaviour.

## Further Notes

- Because commit replaces the panels, a mismatch between the panels updated during the batch and the authoritative view only lasts until the batch commits.
- A combatant killed mid-batch shows an empty HP bar until the commit removes its panel.
