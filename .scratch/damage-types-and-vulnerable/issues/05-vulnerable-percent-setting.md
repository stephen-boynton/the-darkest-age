Status: ready-for-agent
Blocked by: 04

# 05: Vulnerable % setting, end to end

**What to build:** Designers can tune the Vulnerable percentage per stack without code changes, and the value reaches every battle.

- `vulnerablePercentPerStack` is added to the settings file and `validateSettings`: an integer from 1 to 100, default 25.
- The CMS Settings page gets a "Vulnerable % per stack" number field.
- Every place that builds a battle passes the value into `RulesConfig`: the server, the balance CLI and replay. Replays stay deterministic. Changing the value changes how recorded battles replay, the same as the initiative and AI settings.
- The client receives the value with the settings it already reads at startup, ready for ticket 06's tooltip.

Spec: `../spec.md`.

- [ ] Settings validation applies the default, and rejects out-of-range and non-integer values.
- [ ] The CMS settings draft round-trips the new field, and the Settings page shows it.
- [ ] A battle built by the server, the balance CLI or replay uses the configured value.
- [ ] The client has the configured value available.
