# 10: The `rules` profile and Roll cards

Type: grilling
Status: resolved
Blocked by: 01, 02

## Question

Does the `rules` AI profile's fixed pass order need any change for Chance cards and HP loss, or does it play them like any other action card?

- It plays the first affordable action card at its first valid target. That includes a Roll card whatever its odds, and a card whose unconditional or backfire HP loss can kill its own player. Should it ever refuse a play that could kill itself (e.g. skip a card whose worst-case HP loss ≥ its current HP), or is the "weak baseline" allowed to do that?
- Whether its behaviour needs a test pinned alongside the existing pass-order tests.

## Comments

**From Starter Chance cards (08).** The only self-harm among the starter cards is Reckless Blow's backfire, Lose 3 HP on a d6 roll of 1–3. The rules profile could kill itself only from 3 HP or less. The `chance-warden` preset runs under the rules profile and is reported but not gated, so a self-kill habit would show up there without failing acceptance.

## Answer

Resolved by grilling on 2026-09-28.

**No change to the pass order.** The `rules` profile plays a Chance card, or any card with HP loss, like any other action card: the first affordable one at its first valid target, whatever its odds and whatever its own HP. That includes playing Reckless Blow at 3 HP or less, where the backfire can kill it. It is the fixed, judgement-free weak baseline. Weighing outcomes is the Turn planner's job. A Chance card is always an `action`-row card, and its targets come from the shared valid actions (aim looks through branches, per ticket 01), so `passOrderIntent` needs no code change.

Rejected:
- Refusing only certain death (unconditional HP loss ≥ current HP). No card has an unconditional HP-loss cost yet, so it would guard content that doesn't exist. Reopen it when such a card ships (see the map's Out of scope).
- Refusing worst-case death (unconditional plus worst branch). It adds outcome reasoning to a profile defined by having none.

A self-kill habit shows up in the `chance-warden (rules)` preset's balance report, which is reported but not gated (ticket 08).

**Test.** One pass-order test in `test/enemy-policy.test.ts`: the `rules` profile plays a Chance card from the action row at its first valid target, including at low HP where the backfire could kill it. It pins (a) as deliberate and catches a later change that makes Roll cards unplayable for the pass order.
