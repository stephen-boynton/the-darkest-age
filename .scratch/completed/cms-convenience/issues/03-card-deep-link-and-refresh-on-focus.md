# 03: Card deep link + refresh on focus

**What to build:** A CMS URL with a card id, for example `?card=attack`, opens that card's editor directly. An unknown id leaves the user on the home page with the list status "Card '<id>' not found". Opening a card editor puts its id in the URL, and closing the editor removes it, so a refresh returns to the same place. Separately, the CMS reloads its catalogs whenever the window regains focus, so edits saved in another tab show up on return.

There is no router library. On mount, after the catalogs load, the app reads the `card` query param. Opening and closing the card editor keeps the URL in sync with `history.replaceState`. Reload already keeps a dirty Settings draft. Card, deck and class editor drafts don't depend on reload and must stay untouched, so an in-progress deck draft survives returning to the tab.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] App test: loading with `?card=<id>` opens that card's editor
- [ ] App test: `?card=missing` shows the not-found list status on the home page
- [ ] Opening a card editor sets `card` in the URL, and closing the editor clears it
- [ ] Window focus reloads the catalogs
- [ ] An open deck, class or card editor draft isn't changed by a focus reload
- [ ] `npm test` and `npm run check` pass in the CMS
