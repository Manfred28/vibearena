/**
 * Deterministic Mulberry32 PRNG.
 * Pure math — zero reliance on Math.random() or system clock.
 */
export interface SeededRng {
  readonly seed: number;
  /** Returns deterministic float in [0, 1). */
  next(): number;
  /** Returns deterministic float in [min, max). */
  range(min: number, max: number): number;
  /** Returns deterministic integer in [min, max] inclusive. */
  int(min: number, max: number): number;
  /** Picks one deterministic element from a non-empty array. */
  pick<T>(items: readonly T[]): T;
  /** Returns internal uint32 state for snapshot inspection if needed. */
  getState(): number;
}

export function createRng(seed: number): SeededRng {
  const normalizedSeed = (seed >>> 0) || 1;
  let state = normalizedSeed;

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    seed: normalizedSeed,
    next,
    range(min: number, max: number): number {
      return min + next() * (max - min);
    },
    int(min: number, max: number): number {
      const lo = Math.ceil(min);
      const hi = Math.floor(max);
      return lo + Math.floor(next() * (hi - lo + 1));
    },
    pick<T>(items: readonly T[]): T {
      const idx = Math.floor(next() * items.length);
      return items[idx];
    },
    getState(): number {
      return state;
    },
  };
}
