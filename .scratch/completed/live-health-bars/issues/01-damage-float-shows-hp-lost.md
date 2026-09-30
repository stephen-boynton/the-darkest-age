# 01: Damage float shows the HP actually lost

**What to build:** When a hit lands, its damage float shows the HP the target actually lost. The rules already emit `DamageDealt` with `amount` net of block (HP lost) and `blocked` as the block consumed. The float currently subtracts `blocked` from `amount` a second time, so 7 damage into 2 block floats `-3` although the target lost 5 HP.

After this ticket a `DamageDealt` with a positive `amount` floats `-amount`. A hit with `amount` 0 and a positive `blocked` floats "blocked". Other amount-carrying events keep their `+amount` float. The rules and the event shape do not change.

The float is computed as plain data by the battle view-model's visual-effect computation, so it is tested without a canvas.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] A `DamageDealt` with a positive `amount` floats `-amount`, whatever `blocked` is
- [x] A `DamageDealt` with `amount` 0 and positive `blocked` floats "blocked"
- [x] Other amount-carrying events still float `+amount`
- [x] Existing expectations built on the double-subtracted value (e.g. `amount: 7, blocked: 2` floating `-5`) are updated to the corrected semantics
- [x] View-model tests cover the net-amount and fully-blocked cases
- [x] Battle-screen tests that play a `DamageDealt` see the corrected float text
