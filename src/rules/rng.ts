const UINT32 = 2 ** 32;

export function nextRandom(state: number): { state: number; value: number } {
  let t = (state + 0x6D2B79F5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return { state: t >>> 0, value: ((t ^ (t >>> 14)) >>> 0) / UINT32 };
}

export function shuffle<T>(items: readonly T[], seed: number): { items: T[]; state: number } {
  const result = [...items]; let state = seed >>> 0;
  for (let i = result.length - 1; i > 0; i--) {
    const random = nextRandom(state); state = random.state;
    const j = Math.floor(random.value * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return { items: result, state };
}
