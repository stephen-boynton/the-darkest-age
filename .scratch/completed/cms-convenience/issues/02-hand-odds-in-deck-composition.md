# 02: Hand odds in deck composition

**What to build:** Each row in the deck builder's composition shows the chance that at least one copy of that card is in a 4-card hand draw, as `×count · NN%`. The chance updates live as copies are added or removed and accounts for total deck size, so adding filler lowers every other card's odds. The summary bar states the hand size the odds assume (4).

The odds live in the deck-draft module, next to `deckSummary`: `handChance(copies, deckSize, handSize = HAND_SIZE)` with `HAND_SIZE = 4`. It uses the hypergeometric "at least one copy" formula `1 − C(N−k, h) / C(N, h)`, computed as a running product rather than with factorials. `copies = 0` gives 0. When `deckSize ≤ handSize` and copies > 0, the result is 1.

The fixed 4 is a deliberate visual heuristic. It assumes a hand drawn from a freshly shuffled full deck. It is not the **Class**'s own hand draw amount; using that is out of scope.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Unit tests: 1 of 10 → 40%, 2 of 10 → ~66.7%, 3 of 4 → 100%, 0 copies → 0
- [ ] Composition rows show `×count · NN%`
- [ ] DeckBuilder test: the odds text appears and updates after clicking pool cards
- [ ] The summary bar shows the assumed hand size (4)
- [ ] A deck of 4 or fewer cards shows 100% for each card in it
- [ ] `npm test` and `npm run check` pass in the CMS
