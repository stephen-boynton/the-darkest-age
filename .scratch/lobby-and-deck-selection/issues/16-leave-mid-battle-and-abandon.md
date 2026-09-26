# 16: Leave mid-battle and abandon

**What to build:** A player can deliberately leave a battle, and any human seat release during a battle ends it for everyone with no winner. Remaining players see why it stopped and return to the same lobby. See spec "Server: room runtime" (Abandon), "Server: ownership signals" (ordering), "Client: presentation" (Leave button, Abandon), and decision ticket 02.

**Blocked by:** 15 (Battle end and rematch)

**Status:** ready-for-agent

- [ ] Konva Leave button in the battle turn header beside the timer; native `confirm("Leave? This ends the battle for everyone.")`
- [ ] On confirm the client sends `leave`, hides the stage at once, and goes to browsing
- [ ] Server: any human seat release while `in_battle` (leave, grace expiry, termination) ends the battle with no winner and sends `room_state` with status `lobby` and `lastResult: {kind: 'abandoned'}`
- [ ] Signal order for a mid-battle release: `seat_released`, `battle_ended {result: 'abandoned'}`, then `host_passed` if the host left, or `room_closed` if no owned seat remains (no `host_passed` then)
- [ ] Remaining clients call `animator.reset()`, lock input, and show the end banner with "Battle abandoned — a player left" and Return to lobby, landing in the same lobby
- [ ] Tests: runtime abandon on leave and on grace expiry, signal sets and ordering; reducer abandon path
- [ ] `pnpm verify` passes
