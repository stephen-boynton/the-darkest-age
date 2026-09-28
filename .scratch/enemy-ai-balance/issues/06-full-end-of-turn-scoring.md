# 06: Full end-of-turn scoring

**What to build:** The planner weighs defence, statuses, synergy and energy use, not just damage. Its synergy play looks intentional, and it spends its energy well.

The remaining weighted terms, beneath the lexicographic win/loss ordering:
- own block that will still stand when enemies act;
- poison and other statuses applied, and their expected remaining value;
- value of this seat's staged synergy slots (expected combo or fallback value, discounted);
- a small penalty for unspent energy when a positive-value play was available.

All weights live in the profile entry, so tuning the AI never means editing search code. Scoring reads only the state the planner is allowed to see.

**Blocked by:** 03 (Turn planner tracer)

**Status:** resolved

- [x] Every scoring term's weight lives in the profile entry
- [x] Scenario test: it closes a pairable combo when that scores best
- [x] Scenario test: it declines to stage a synergy card when staging is worse than the alternatives
- [x] Scenario test: it doesn't end turn with a positive-value affordable play unused
- [x] Scenario tests from 03 still pass
- [x] Tests don't assert on specific weights or intermediate scores
