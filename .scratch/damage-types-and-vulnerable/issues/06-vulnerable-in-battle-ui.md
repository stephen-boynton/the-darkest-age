Status: ready-for-agent
Blocked by: 04, 05

# 06: Vulnerable in the battle UI

**What to build:** Players can see who is Vulnerable, by how much, and what a Vulnerable card does.

- The status chip reads "<Tag> Vulnerable <stacks>" (e.g. "Fire Vulnerable 2"), or "Vulnerable to all damage" for the `damage` tag, plus the remaining turns.
- The tooltip reads "Takes +N% <tag> damage", with N computed from the configured percentage (stacks × percentage per stack).
- Card text reads "Make the target vulnerable to <tag> (<amount>) for <duration> turn(s)", pluralised correctly.
- The battle log shows the final, amplified damage. That comes for free from `DamageDealt`; just confirm it.

Spec: `../spec.md`.

- [ ] Battle view model tests cover the chip label and remaining turns for a damage-type tag and for `damage`.
- [ ] A tooltip test checks the text uses the configured percentage, not a hard-coded 25.
- [ ] Card text tests cover a `vulnerable` effect, including the singular "turn".
