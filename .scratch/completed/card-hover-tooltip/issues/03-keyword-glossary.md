# 03: Keyword glossary in card details

**What to build:** When a card uses a status, its tooltip ends with one glossary line per status explaining what it does, derived from the status behaviour in the rules:

- **Poison:** HP loss at turn start, ignoring block
- **Strength:** +N damage dealt
- **Frail:** N less block gained
- **Disarm:** check the play gate in the rules for the exact effect before wording

Each status appears once, only if the card uses it.

**Blocked by:** 01 — Hand card tooltip — action cards

**Status:** ready-for-agent

- [ ] Test covers a status card producing its glossary line
- [ ] A card using the same status twice gets one glossary line
- [ ] Glossary wording matches actual rules behaviour (incl. Disarm)
- [ ] `pnpm verify` passes
