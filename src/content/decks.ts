// Deck content rules shared by the content catalog and the card editor's deck store.
// Pure: no JSON imports and no DOM, so every surface can bundle it.

/** The migration message for a deck still carrying the retired Deck type. */
export function retiredDeckTypeError(deckId: string): string {
  return `Deck ${deckId} carries deckType, which is retired: remove it (a class's classType now says who it is for)`;
}
