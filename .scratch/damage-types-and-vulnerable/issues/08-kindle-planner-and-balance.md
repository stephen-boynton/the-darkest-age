Status: ready-for-agent
Blocked by: 03, 04, 05

# 08: Kindle, turn planner and balance run

**What to build:** Pyrotechnik can ramp, and the AI plays it the way it's designed to.

- Content: a new **Kindle** card, with `actionCost` 1, action `[vulnerable { tag: fire, amount: 2, duration: 2 }]`, tagged `fire`. It replaces one Aflame in the `pyrotechnik` deck. Art can fall back to the card back.
- **Turn planner:**
  - Position scoring credits remaining Vulnerable on enemies under `statusValue`, as Strength is credited on allies. Stacks × remaining duration is a suitable measure.
  - Effect valuation of a `vulnerable` effect mirrors poison and Strength.
  - Expected incoming damage applies the Vulnerable multiplier for the attacking card's tags.
- AI profiles: the `rules` profile needs only legal targeting; confirm it.
- Balance: the smoke run over shipped presets still passes. Run a Pyrotechnik preset and record the result in a `## Comments` section on this ticket.
- Docs: check CONTEXT.md (**Vulnerable**, **Damage type**, **Strength**) and ADR 0016 against what was built, and update CONTEXT.md if anything changed.

Spec: `../spec.md`.

- [ ] Shipped content validates with Kindle in the Pyrotechnik deck.
- [ ] Given a hand with Kindle and a fire attack and enough energy, the planner plays Kindle before the attack on the same target.
- [ ] Scoring credits remaining Vulnerable on enemies.
- [ ] The planner's expected incoming damage reflects Vulnerable on the defender.
- [ ] The balance smoke run passes, and the Pyrotechnik preset result is recorded on this ticket.
- [ ] CONTEXT.md matches the implemented behaviour.
