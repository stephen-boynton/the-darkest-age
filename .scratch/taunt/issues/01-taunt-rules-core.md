Status: ready-for-agent
Blocked by: none

# Taunt rules core

Add optional status `source`, effect kinds `taunt` and `tauntAll` (duration, no amount), Disarm-style countdown at owner's turn end, re-taunt overwrite (longer duration, newer source). Restrict enemy-aimed valid targets to a living taunter in the single valid-actions computation; make attack-all (`damageAll`) cards unplayable via the shared play gate with a new reject reason; tighten session intent validation for explicit enemy targets; coerce enemy targets to the taunter at resolution (staged and expiry fallbacks). Taunter death reverts everything. Tests per spec Testing Decisions (rules/session seam).

Spec: `../spec.md`.
