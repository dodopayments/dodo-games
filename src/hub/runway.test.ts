import { describe, expect, it } from 'vitest';
import { createRng, random } from '../engine/rng.ts';
import { advance, jump, months, newRunway, type Runway, speedAt } from './runway.ts';

const FRAME = 1 / 60;

/** Jumps when a bill is `lead` seconds away, or never. */
function play(seed: number, seconds: number, lead: number | null): Runway {
  const rng = createRng(seed);
  const run = newRunway();
  for (let t = 0; t < seconds && !run.over; t += FRAME) {
    const next = run.bills.find((bill) => bill.x > 41);
    if (lead !== null && next && next.x - 41 < speedAt(run.time) * lead) jump(run);
    advance(run, FRAME, () => random(rng));
  }
  return run;
}

describe('the hidden game', () => {
  it('ends at the first bill for a player who never jumps', () => {
    const run = play(1, 30, null);
    expect(run.over).toBe(true);
    expect(run.time).toBeLessThan(6);
  });

  it('can always be survived by jumping in time, even at top speed', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const run = play(seed, 75, 0.2);
      expect(run.over, `seed ${seed} at ${run.time.toFixed(1)} s`).toBe(false);
      expect(months(run)).toBeGreaterThanOrEqual(74);
    }
  });

  it('allows one jump at a time and none after the run has ended', () => {
    const run = newRunway();
    expect(jump(run)).toBe(true);
    advance(run, FRAME, () => 0.5);
    expect(jump(run)).toBe(false);
    expect(jump({ ...newRunway(), over: true })).toBe(false);
  });

  it('plays the same at any frame rate', () => {
    const slow = newRunway();
    const fast = newRunway();
    for (let i = 0; i < 60; i++) advance(slow, 1 / 30, () => 0.5);
    for (let i = 0; i < 240; i++) advance(fast, 1 / 120, () => 0.5);
    expect(slow.distance).toBeCloseTo(fast.distance, 1);
    expect(slow.bills.length).toBe(fast.bills.length);
  });
});
