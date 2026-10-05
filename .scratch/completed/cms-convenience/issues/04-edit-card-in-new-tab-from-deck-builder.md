# 04: Edit card in new tab from the deck builder

**What to build:** Every card in the deck builder pool and every composition row has a small edit link. The link opens that card's editor in a new browser tab, so the deck being edited stays open in the original tab. Clicking the link does not add a copy of the card to the deck. When the designer saves the card and returns to the deck tab, the focus refresh from ticket 03 brings the stats and pool up to date.

The link is a real anchor to `?card=<id>` with `target="_blank"`. Its click stops propagation so the pool's add action doesn't fire. If two tabs edit the same card, the existing optimistic-concurrency conflict prompt on save still applies.

**Blocked by:** 03 (card deep link + refresh on focus)

**Status:** ready-for-agent

- [ ] Pool cards and composition rows each have an edit link
- [ ] DeckBuilder test: the edit link has `href="?card=<id>"` and `target="_blank"`
- [ ] DeckBuilder test: clicking the edit link doesn't add a copy
- [ ] Manual check: the link opens the card editor in a new tab; after saving there and returning, the deck tab shows the updated card and the deck draft is intact
- [ ] `npm test` and `npm run check` pass in the CMS
