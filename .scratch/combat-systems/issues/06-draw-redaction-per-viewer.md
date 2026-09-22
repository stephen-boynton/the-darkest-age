# 06: Draw redaction per viewer

**What to build:** Hidden card draws stay hidden: the drawing viewer's CardsDrawn event carries the full cardIds array, while every other viewer (opponents, spectators) receives cardIds: null with count preserved. The Rules layer stays seat-agnostic and keeps emitting the full array; redaction happens in the Session layer when producing per-viewer views/events.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] Drawing viewer's CardsDrawn event contains the full cardIds array and count
- [ ] Every non-drawing viewer sees cardIds: null with count preserved
- [ ] Rules layer CardsDrawn schema unchanged (cardIds: string[] | null plus count)
- [ ] Spectator seat (-1) also receives redacted events
- [ ] Replay/seeded tests confirm redaction is deterministic and seat-aware
