# 03: Resolve the core turn and card flow

**What to build:** A battle can advance through `TURN_START`, `MAIN`, and `TURN_END`; a human combatant can play action cards or end their turn, with energy costs and card movement handled correctly.

**Blocked by:** 02: Construct seeded battles from mode specifications

**Status:** ready-for-agent

- [ ] Turn phases advance correctly and emit the corresponding events.
- [ ] Playing an action card spends its energy cost, removes it from the hand, applies its effects, and moves it to discard.
- [ ] Playing an exhausting card moves it to exhaust instead of discard.
- [ ] Ending a turn advances to the next living combatant and restores the correct energy.
- [ ] Draw, discard, and exhaust flows behave correctly when cards are available or require reshuffling.
- [ ] Invalid or unavailable intents leave the battle state unchanged.
