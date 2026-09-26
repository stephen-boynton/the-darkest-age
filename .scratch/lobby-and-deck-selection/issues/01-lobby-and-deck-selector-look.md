# Lobby and deck selector look

Type: prototype
Status: resolved

## Question

What should the lobby screens look like, and should they render as DOM/HTML or on the Konva stage like the battle (ADR 0005)?

Make rough screens to react to for: the display-name prompt, the room list (with create room + mode choice), the room lobby (seats, who's host, per-seat deck selection showing deck name + description, ready toggle, host Start button, host override of AI-seat decks), and the return-to-lobby after a battle. Decide the rendering tech and the visual direction.

## Comments

- Prototype built (uncommitted, throwaway): `lobby-prototype.html` + `src/client/lobby-prototype/`, run `pnpm prototype:lobby`. Variants via `?variant=A|B|C`, screens via `?screen=name|rooms|lobby|return`. A = DOM menus, B = Konva war table, C = DOM deck gallery. Deck names/descriptions are placeholders pending "Canonical deck metadata". Reviewed by the human; see Answer.

## Answer

**Rendering: DOM/CSS, not Konva.** The lobby screens are DOM, matching the DOM-only presentation style in ARCHITECTURE.md. ADR 0005's Konva decision stays scoped to the battle screen. A text input for the name, deck dropdowns and galleries, and scrolling room lists are all native in the DOM; on Konva each would need a DOM overlay or a hand-built version.

**Visual direction: variant C, "DOM deck gallery".** The human confirmed the screen behaviour as prototyped, with no changes:
- **One persistent split screen, not a stack of menu pages.** A top bar holds the brand and an inline editable **display-name chip**. The "name prompt" is that chip in a highlighted empty state, and the rest of the UI stays inert until a name is saved. The name can be edited later from the same chip.
- **Left rail = the room list, always visible.** Each entry shows the host name, the mode, and human-seat pips (filled/needed). In-battle and full rooms are listed but dimmed and can't be joined. Below the list are "New room" buttons, one per mode. The mode is locked once the room is created.
- **Main area = the room lobby.** Seats are a compact strip of chips showing occupant (♛ for host, "(AI)" for AI seats), deck name, and ready dot. Below them is a **deck gallery** of cards showing name, description, and card counts, with the picked deck highlighted. Clicking your own seat chip, or an AI seat's chip if you're host, picks which seat the gallery edits.
- **Sticky footer:** Leave on the left; Ready/Unready and the host's Start ▶ on the right. Start is disabled until every human seat is filled and ready.
- **Post-battle return:** the same lobby with a dismissible result strip (Victory/Defeat, turn count, "same seats — change decks or ready up for a rematch").

Prototype (primary source): branch `prototype/lobby-look`, commit 0537913. Run `pnpm prototype:lobby` there and open `?variant=C`.
