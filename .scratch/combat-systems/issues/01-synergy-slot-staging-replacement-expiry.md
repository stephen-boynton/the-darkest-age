# 01: Synergy slot staging, replacement and expiry

**What to build:** A player can play a card in the synergy row to stage a combo slot: the card exhausts and a CardPlayed event (row 'synergy', destination 'exhaust') is emitted. Staging again while holding a slot replaces it and emits SynergyExpired for the old slot. A slot staged on turn T expires at the boundary of turn T+1 (per its expiresAfterTurn), emitting SynergyExpired and clearing the slot — including the dead-combatant turn-wrap edge case where turn-number arithmetic on activeIndex wrap must not mis-time expiry.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] Playing a synergy card stages a slot (cardId, ownerIndex, colour, stagedTurn) and exhausts the card
- [ ] CardPlayed event emitted with row 'synergy' and destination 'exhaust'
- [ ] Staging while holding a slot replaces the old slot and emits SynergyExpired for it
- [ ] A slot staged on turn T expires at the T+1 turn boundary, emitting SynergyExpired and nulling the slot
- [ ] Expiry timing is correct when a combatant dies and activeIndex wraps (turn-number logic unaffected)
- [ ] Same seeded state and intent sequence produces identical event logs on replay
- [ ] Tests follow the hand-built BattleState fixture patterns of the existing turn-flow and replay tests
