/**
 * A deep copy of plain battle data: objects, arrays and primitives, which is all `BattleState` holds (it stays
 * structured-cloneable). It gives what `structuredClone` would, several times faster, which matters because
 * `resolve` clones at its seam and the turn planner calls `resolve` for every position it searches.
 */
export function clonePlain<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) return value.map(clonePlain) as T;
  const source = value as Record<string, unknown>;
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(source)) copy[key] = clonePlain(source[key]);
  return copy as T;
}
