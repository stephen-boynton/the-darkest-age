# 06: Cards tab table

**What to build:** The Cards tab replaces the large thumbnail grid with a table, one row per **Card (canonical)**. Each row shows a small thumbnail, name, id, colour, action / synergy cost, the one-line effect summary, and an exhaust badge. The table can be sorted by name or by action cost, so the designer can scan the cost curve, and it has a search box that filters by name or id. Hovering a row shows the card stat panel from ticket 01. Clicking a row opens the card editor, and Edit and Delete buttons are also available. "+ New Card" moves out of the header into this tab, and the header keeps Settings, Balance and Deck Builder.

The card table is a new component that matches the class and deck tables from ticket 05: it takes its data plus `onedit` / `ondelete` callbacks, and the app keeps ownership of the delete flow and status. The effect column uses `effectSummary` from the card stat formatter. The `delete-card-*` test ids are kept. Opening a card from the table goes through the same path as ticket 03, so the URL stays in sync. No pagination is needed.

**Blocked by:** 01 (card stat hover — formatter and hover panel), 05 (tabbed home)

**Status:** ready-for-agent

- [ ] Cards tab shows a table row per card with the columns above
- [ ] Sorting by name and by action cost works
- [ ] Search filters by name or id
- [ ] Hovering a row shows the card stat panel
- [ ] Clicking a row or Edit opens the card editor (URL gains `card`); Delete keeps its existing confirmation and `delete-card-*` test id
- [ ] "+ New Card" is on the Cards tab, no longer in the header
- [ ] `npm test` and `npm run check` pass in the CMS
