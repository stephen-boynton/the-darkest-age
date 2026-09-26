# 14: Deck selection in the lobby

**What to build:** Each seated human picks any canonical deck for their own seat from a gallery, and the Host can override any AI seat's deck. The chosen decks are what the battle deals from. See spec "Server: room runtime" (Released seat, Ready, Authority), "Client: lobby flow reducer" (gallery), and decision ticket 04.

**Blocked by:** 09 (Per-combatant decks in battle creation), 12 (Client lobby screen)

**Status:** done

- [x] Protocol parser accepts `select_deck {deckId}` and `set_ai_deck {seat, deckId}` with allow-listed fields
- [x] Seats start on their mode-spec default deck; `room_state` carries each seat's `deckId`
- [x] `select_deck` applies to the sender's own seat only; `set_ai_deck` is host-only and targets AI seats only; unknown deck ids are refused; all refused while in battle
- [x] Changing your own deck clears your ready; AI-deck overrides clear nobody's ready
- [x] A released seat's deck resets to the mode default; AI overrides persist for the room's life
- [x] `start` builds the battle with each seat's selected deck id
- [x] Deck gallery shows every canonical deck's name, description, deck-type tag, and card count, with the edited seat's deck highlighted; any deck may be picked regardless of mode or type
- [x] Seat chips show the deck name; the Host clicking an AI chip points the gallery at that seat; default is the player's own seat
- [x] No signal for deck selection or AI overrides
- [x] Tests: runtime (selection, validation, authority, ready rules, reset on release, per-seat decks reaching the battle), protocol parser, reducer gallery projection
- [x] `pnpm verify` passes
