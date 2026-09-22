# 03: Route authoritative intents through the room runtime

**What to build:** A serialized room mutation path that receives WebSocket intents, applies them through the Session, and broadcasts complete seat-specific updates without leaking private information.

**Blocked by:** 01: Complete the authoritative Session contract; 02: Add room lifecycle and seat ownership

**Status:** ready-for-agent

- [ ] A joined player can submit card-play and end-turn intents and receives an update containing the resulting events, complete seat-specific view, valid actions, and acknowledgement of that player's sequence number.
- [ ] Other connected seats receive the same authoritative state change without the submitting player's acknowledgement.
- [ ] Draw events reveal card ids only to the drawing seat; all other seats receive the draw count with card ids redacted. No message exposes the seed or deck order.
- [ ] Invalid, out-of-turn, malformed, duplicated, non-monotonic, or oversized messages produce private errors or rejections and never mutate the battle.
- [ ] Per-connection sequence numbers are monotonic, acknowledgements are sent only to the submitting seat, and the existing room-id and mode validation remains enforced.
- [ ] AI turns resolve synchronously as part of the same authoritative mutation, with no AI timer or intermediate client-controlled state.
- [ ] Human turns automatically submit `END_TURN` after 60 seconds, with the timer keyed to the turn number and active seat rather than card plays; timer expiry and reconnect races are serialized safely.
- [ ] Headless runtime tests cover intent broadcasts, private rejection, sequence enforcement, redaction, AI advancement, timer expiry, and reconnect during an active timer.
