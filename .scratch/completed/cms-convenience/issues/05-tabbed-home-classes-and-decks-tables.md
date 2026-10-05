# 05: Tabbed home — Classes and Decks tables

**What to build:** The CMS home page is split into tabs: `Cards (n) | Classes (n) | Decks (n)`, each with its count. The active tab is kept in the URL (`?tab=`), so a refresh or deep link lands on the same tab. The Classes and Decks tabs each become a roomy, consistent table with a search box (filtering by name or id), their create button (+ New Class, + New Deck), clicking a row to open its editor, and explicit Edit and Delete buttons. Rows have bigger text and more padding than today's bullets, and highlight on hover.

- Classes table: name, id, player / enemy / both label, HP / energy / hand draw, and default deck name.
- Decks table: name, id, card count, and which classes use the deck as their default, so the delete guard is visible before a click.

The tables are new components pulled out of the app shell. Each takes its data plus `onedit` / `ondelete` callbacks, and the app keeps ownership of delete flows, editor sessions and status. The existing delete confirmations, the list status line, and the test ids `edit-class-*`, `delete-class-*`, `edit-deck-*` and `delete-deck-*` are kept. The `tab` param reads and writes through the same URL sync as ticket 03. For now the Cards tab shows today's card grid unchanged; ticket 06 replaces it.

**Blocked by:** 03 (card deep link + refresh on focus — shared URL sync)

**Status:** ready-for-agent

- [ ] Tab bar shows Cards / Classes / Decks with counts; switching tabs shows the matching content
- [ ] `?tab=` selects the tab on load, and switching tabs updates the URL
- [ ] Classes and Decks tables show the columns above, with search by name or id
- [ ] Clicking a row opens its editor; Edit and Delete buttons work
- [ ] App test: after switching tabs, the existing edit/delete test ids still work
- [ ] Delete confirmations, the deck delete guard, and the list status line behave as before
- [ ] `npm test` and `npm run check` pass in the CMS
