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

## Comments

**Balance run (ticket 08).** 500 seeds, each played twice with seats swapped, turn cap 60. "Before" is the same build with the old Pyrotechnik deck (three Aflame, no Kindle).

`npm run balance coop-queen-and-spiders` (Warden + Pyrotechnik vs Spider Queen + 2 Baby Spiders):

| Profile | Team 0 win rate before | after | Pyrotechnik damage / round before | after | Kindle action plays / draw |
| --- | --- | --- | --- | --- | --- |
| rules | 78.3% (75.6–80.7) | 75.0% (72.2–77.6) | 8.76 | 9.18 | 0.67 |
| planner | 94.6% (93.0–95.8) | 94.8% (93.2–96.0) | 8.17 | 9.05 | 0.55 |

A one-off 1v1 request (Pyrotechnik vs Spider Queen, not a shipped preset) to isolate the class:

| Profile | Pyrotechnik win rate before | after | Pyrotechnik damage / round before | after |
| --- | --- | --- | --- | --- |
| rules | 1.4% | 1.0% | 3.86 | 4.14 |
| planner | 1.6% | 2.6% | 4.27 | 6.08 |

What it shows: the planner ramps with Kindle. Pyrotechnik's damage per round rises about 11% in coop and about 42% in the 1v1. The rules profile gains less, because it plays Kindle wherever it falls in hand order. Win rates barely move. The coop preset is already lopsided toward the players, and a lone Pyrotechnik loses to the Queen in about 2.3 rounds, before a ramp can pay off. Retuning is out of scope for this ticket.

Smoke run: every preset whose deck exists passes: no rejections, no stalls, byte-identical replays, Warden mirror in band, Taunt played. The `chance-warden` and `disarm-warden` presets still fail. Their decks (`warden_chance`, `warden_disarm`) are missing from `decks.json`, both here and on `main`. That is the presets/content drift that predates this work.
