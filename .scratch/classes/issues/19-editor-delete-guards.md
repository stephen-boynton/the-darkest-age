# 19: Editor delete guards for classes and decks

**What to build:** Content authors can delete classes, but the editor won't let them break a mode or a class. See [Editor class authoring](05-editor-class-authoring.md).

- **Class delete:** each class row gets 🗑, backed by `/api/delete-class`. The server-side delete reads the mode specs and the added-enemy default, and refuses a referenced class with the referrers named, e.g. "used by mode coop (seat queen); change src/content/modes.ts first".
- **Deck delete guard:** the canonical deck delete gains a class-file option and refuses a deck that is some class's default deck: "default deck of class(es): …; pick another default deck first".
- **Deck rows** show "· default for: Warden, Pyrotechnik" where the Deck type used to be, so the guard is visible before you click.
- 🗑 stays enabled, and a refusal shows in the status line.

**Blocked by:** 17 (Retire Deck type), 18 (Editor class authoring)

**Status:** ready-for-agent

- [ ] Store test: deleting an unreferenced class removes it from `classes.json`
- [ ] Store test: deleting a class named by a mode spec or the added-enemy default is refused, naming each referrer (mode and seat, or the added-enemy default)
- [ ] Store test: deleting a deck that is a class's default deck is refused, naming those classes
- [ ] Deck rows show "default for: …" for decks some class uses
- [ ] Refusals show in the status line, and nothing is written
