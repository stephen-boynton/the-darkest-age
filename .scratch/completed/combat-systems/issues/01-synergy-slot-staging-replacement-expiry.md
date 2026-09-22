# 01: Synergy slot staging, replacement and expiry

**What to build:** A player can play a card in the synergy row to stage a combo slot: the card exhausts and a CardPlayed event (row 'synergy', destination 'exhaust') is emitted. Staging again while holding a slot replaces it and emits SynergyExpired for the old slot. A slot staged on turn T expires at the boundary of turn T+1 (per its expiresAfterTurn), emitting SynergyExpired and clearing the slot — including the dead-combatant turn-wrap edge case where turn-number arithmetic on activeIndex wrap must not mis-time expiry.

**Blocked by:** None (can start immediately).

**Status:** done

- [x] Playing a synergy card stages a slot (cardId, ownerIndex, colour, stagedTurn) and exhausts the card
- [x] CardPlayed event emitted with row 'synergy' and destination 'exhaust'
- [x] Staging while holding a slot replaces the old slot and emits SynergyExpired for it
- [x] A slot staged on turn T expires at the T+1 turn boundary, emitting SynergyExpired and nulling the slot
- [x] Expiry timing is correct when a combatant dies and activeIndex wraps (turn-number logic unaffected)
- [x] Same seeded state and intent sequence produces identical event logs on replay
- [x] Tests follow the hand-built BattleState fixture patterns of the existing turn-flow and replay tests
