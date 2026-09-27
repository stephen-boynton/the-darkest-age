# 07: Sharpshot and Fireball content, plus glossary

**What to build:** The two reference cards join the card catalog, so designers can build Archer and Mage decks around them, and the domain glossary describes the finished mechanic. No deck changes are made. The catalog file has uncommitted user edits, which must be preserved: append the cards, don't rewrite the file.

| Card | Condition | Fallback | Combo | Synergy cost | Expires after |
|---|---|---|---|---|---|
| Sharpshot (red) | `didNotDefendLastTurn` | `damage 9` | `damageAll 6` | 1 | 1 turn |
| Fireball (red) | `selfHpBelow 0.5` | `damage 10` | `damageAll 8` | 2 | 1 turn |

The numbers are starting points for playtesting.

**Blocked by:** 03 (`didNotDefendLastTurn` condition), 04 (Staging target and fallback on expiry), 05 (Both combo effects fire)

**Status:** ready-for-agent

- [ ] Sharpshot and Fireball are appended to the card catalog with the values above; the existing uncommitted edits in that file are preserved, and no deck is changed
- [ ] A content test proves the shipped catalog, including both cards, loads
- [ ] A rules test with a hand-built battle pairs Sharpshot with Fireball and shows each living enemy taking damage from both combo effects
- [ ] CONTEXT.md adds **Staging condition**, **Fallback** and **Combo effect**, and updates **Combo pairing** (both effects fire) and **Slot expiry** (fires the fallback)
