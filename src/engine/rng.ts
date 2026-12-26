/** Seeded random numbers (mulberry32). The state is a plain object, so a sim can keep it inside its own state. */
export interface Rng {
  a: number;
}

export function createRng(seed: number): Rng {
  return { a: seed >>> 0 };
}

/** Uniform in [0, 1). */
export function random(rng: Rng): number {
  rng.a = (rng.a + 0x6d2b79f5) >>> 0;
  let t = rng.a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function range(rng: Rng, min: number, max: number): number {
  return min + random(rng) * (max - min);
}

/** Integer in [0, n). */
export function int(rng: Rng, n: number): number {
  return Math.floor(random(rng) * n);
}

export function chance(rng: Rng, p: number): boolean {
  return random(rng) < p;
}

export function pick<T>(rng: Rng, items: readonly T[]): T {
  const item = items[int(rng, items.length)];
  if (item === undefined) throw new Error('pick() needs at least one item');
  return item;
}

export function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = int(rng, i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}
