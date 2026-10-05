# 02: Chance and Synergy wording in card details

**What to build:** Tooltips for dice cards and synergy cards explain how they work in plain sentences, extending the generated card details:

- **Chance:** "Roll a d6 (50%): on 4–6, …; on 1–3, …" — the failure clause only when the card has a failure outcome.
- **Synergy (N energy):** "Stage it in the synergy strip. Requires: …. If an ally plays a card onto it: <combo effect>. If it expires unpaired (after N turns): <fallback>." Confirm the expiry semantics in the rules before wording the turn count.

Each section appears only when relevant to the card.

**Blocked by:** 01 — Hand card tooltip — action cards

**Status:** ready-for-agent

- [ ] Tests cover a Chance card with and without a failure outcome
- [ ] Tests cover a synergy card with requirements and a fallback
- [ ] Expiry wording matches the rules' actual expiry behaviour
- [ ] Hovering such cards in hand shows the new sections
- [ ] `pnpm verify` passes
