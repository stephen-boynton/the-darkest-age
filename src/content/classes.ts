// Class content helpers shared by the server, the client, and the card editor.
// Pure: no JSON imports and no DOM, so every surface can bundle it.

/** Muted tints a class placeholder is drawn in; a class's id picks one. */
export const CLASS_PLACEHOLDER_TINTS: readonly string[] = [
  '#6b4e3d', '#4f5d3a', '#3d5566', '#5c3f5e', '#6a5a33', '#34595a', '#5e3a3a', '#4a4a63'
];

/**
 * What a class without served art shows: its initials over a tint. The tint
 * hashes the id, which locks after the first save, so it never shifts.
 */
export function classPlaceholder(klass: { id: string; name: string }): { initials: string; tint: string } {
  return { initials: initialsOf(klass.name), tint: CLASS_PLACEHOLDER_TINTS[hash(klass.id) % CLASS_PLACEHOLDER_TINTS.length]! };
}

/** First letters of the first two words ("SQ"), or a lone word's first two letters ("Wa"). */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(word => word.length > 0);
  if (words.length >= 2) return (words[0]![0]! + words[1]![0]!).toUpperCase();
  const word = words[0] ?? '';
  return word.slice(0, 1).toUpperCase() + word.slice(1, 2).toLowerCase();
}

/** FNV-1a over the id's UTF-16 code units: stable across runs and platforms. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value;
}
