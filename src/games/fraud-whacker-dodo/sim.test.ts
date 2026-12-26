import { describe, expect, it } from 'vitest';
import { STEP } from '../../engine/loop.ts';
import { createState, type Kind, RULES, type State, step, type WhackEvent } from './sim.ts';

/** A run where nothing pops up by itself. */
function quiet(): State {
  const state = createState(1);
  state.sincePop = -Infinity;
  return state;
}

function put(state: State, kind: Kind, hole = 0, life = 1): void {
  state.targets.push({ id: state.nextId++, hole, kind, pose: 'up', age: 0, life });
}

function run(state: State, seconds: number): WhackEvent[] {
  const events = [];
  for (let i = 0; i < Math.round(seconds / STEP); i++) events.push(...step(state, []));
  return events;
}

function hit(state: State, kind: Kind) {
  state.targets = [];
  put(state, kind);
  return step(state, [0]);
}

/** Plays from a moment in the ramp and reports every pop with its time, clearing the board as it goes. */
function pops(from: number, count: number, frenzy = false) {
  const state = createState(5);
  state.seconds = from;
  const seen: { at: number; kind: Kind; life: number }[] = [];
  for (let t = 0; seen.length < count; t += STEP) {
    if (frenzy) state.frenzy = 5;
    state.seconds = from;
    state.targets = [];
    step(state, []);
    for (const { kind, life } of state.targets) seen.push({ at: t, kind, life });
  }
  return seen;
}

function gap(from: number, frenzy = false): number {
  const seen = pops(from, 21, frenzy);
  return ((seen[20]?.at ?? 0) - (seen[0]?.at ?? 0)) / 20;
}

const off = (value: number, wanted: number) => Math.abs(value - wanted);

const lifeOf = (from: number, kind: Kind) => pops(from, 80).find((p) => p.kind === kind)?.life;

describe('Fraud Whacker rules', () => {
  it('pays 10, 20 and 15 points, multiplied from combo 3, 6 and 10', () => {
    const state = quiet();
    const points = Array.from({ length: 11 }, () => {
      const event = hit(state, 'fraud').find((e) => e.type === 'hit');
      return event?.points;
    });
    expect(points).toEqual([10, 10, 20, 20, 20, 30, 30, 30, 30, 40, 40]);
    expect(state.score).toBe(280);
    expect(state.bestCombo).toBe(11);
    expect(state.blocked).toBe(11);

    const golden = quiet();
    hit(golden, 'golden');
    expect(golden.score).toBe(20);
    hit(golden, 'decoy');
    expect(golden.score).toBe(35);
  });

  it('counts a target once and keeps its hole busy for a moment', () => {
    const state = quiet();
    put(state, 'fraud', 4);
    const events = step(state, [4, 4]);
    expect(events.map((e) => e.type)).toEqual(['hit', 'miss']);
    run(state, RULES.hitCooldown - STEP * 2);
    expect(state.targets).toHaveLength(1);
    run(state, STEP * 3);
    expect(state.targets).toHaveLength(0);
    expect(state.combo).toBe(1);
  });

  it('lands two whacks from the same step', () => {
    const state = quiet();
    put(state, 'fraud', 0);
    put(state, 'golden', 8);
    step(state, [0, 8]);
    expect(state.score).toBe(30);
    expect(state.combo).toBe(2);
  });

  it('charges nothing for an empty hole', () => {
    const state = quiet();
    hit(state, 'fraud');
    step(state, [5]);
    expect(state).toMatchObject({ score: 10, combo: 1, lives: 3 });
  });

  it('takes 25 points and the combo for a legit payment, but never a life', () => {
    const state = quiet();
    for (let i = 0; i < 3; i++) hit(state, 'fraud');
    hit(state, 'legit');
    expect(state).toMatchObject({ score: 15, combo: 0, lives: 3, blocked: 3 });
    hit(state, 'legit');
    expect(state.score).toBe(0);
  });

  it('adds 2 when a legit payment leaves by itself and keeps the combo', () => {
    const state = quiet();
    hit(state, 'fraud');
    put(state, 'legit', 3);
    expect(run(state, 1.1)).toContainEqual({ type: 'safe', hole: 3 });
    expect(state).toMatchObject({ score: 12, combo: 1 });
  });

  it.each(['fraud', 'golden'] as const)('drops the combo when %s escapes', (kind) => {
    const state = quiet();
    hit(state, 'fraud');
    put(state, kind, 3);
    expect(run(state, 1.1)).toContainEqual({ type: 'escape', hole: 3 });
    expect(state).toMatchObject({ score: 10, combo: 0, lives: 3 });
  });

  it('costs a life per chargeback that goes off and ends on the third', () => {
    const state = quiet();
    for (const left of [2, 1, 0]) {
      hit(state, 'fraud');
      put(state, 'decoy', 3);
      expect(run(state, 1.1)).toContainEqual({ type: 'blast', hole: 3 });
      expect(state).toMatchObject({ lives: left, combo: 0 });
      expect(state.phase).toBe(left > 0 ? 'play' : 'over');
    }
    const { score } = state;
    state.sincePop = 99;
    put(state, 'fraud', 1);
    expect(step(state, [1])).toEqual([]);
    expect(state.score).toBe(score);
  });

  it('never blows up a chargeback that was whacked in time', () => {
    const state = quiet();
    put(state, 'decoy', 3);
    step(state, [3]);
    run(state, 2);
    expect(state).toMatchObject({ lives: 3, combo: 1, score: 15 });
  });

  it('pops up the first target after 0.55 s', () => {
    const state = createState(1);
    expect(run(state, 0.5)).toEqual([]);
    expect(run(state, 0.1).map((e) => e.type)).toEqual(['pop']);
  });

  it('spawns faster over 75 seconds, and faster still in a frenzy', () => {
    expect(off(gap(0), 1.05)).toBeLessThan(0.02);
    expect(off(gap(37.5), 0.785)).toBeLessThan(0.02);
    expect(off(gap(75), 0.52)).toBeLessThan(0.02);
    expect(off(gap(300), 0.52)).toBeLessThan(0.02);
    expect(off(gap(0, true), 1.05 * 0.55)).toBeLessThan(0.02);
  });

  it('shortens lifetimes over the ramp, with golden shorter and decoys longer', () => {
    expect(lifeOf(0, 'fraud')).toBeCloseTo(1.55, 3);
    expect(lifeOf(37.5, 'fraud')).toBeCloseTo(1.185, 3);
    expect(lifeOf(75, 'legit')).toBeCloseTo(0.82, 3);
    expect(lifeOf(0, 'golden')).toBeCloseTo(1.55 * 0.62, 3);
    expect(lifeOf(75, 'decoy')).toBeCloseTo(0.82 * 1.15, 3);
  });

  it.each([
    [0, false, 3],
    [37, false, 3],
    [38, false, 4],
    [75, false, 5],
    [0, true, 4],
    [75, true, 6],
  ])('allows at most N targets at %d s (frenzy %s): %d', (seconds, frenzy, most) => {
    const state = createState(2);
    for (let i = 0; i < 900; i++) {
      state.seconds = seconds;
      state.frenzy = frenzy ? 5 : 0;
      for (const target of state.targets) target.life = 99;
      step(state, []);
    }
    expect(state.targets).toHaveLength(most);
    expect(new Set(state.targets.map((t) => t.hole)).size).toBe(most);
  });

  it('mixes the four targets in the original proportions', () => {
    const share = (frenzy: boolean) => {
      const seen = pops(0, 4000, frenzy);
      return (kind: Kind) => seen.filter((p) => p.kind === kind).length / seen.length;
    };
    const normal = share(false);
    expect(off(normal('legit'), 0.2)).toBeLessThan(0.02);
    expect(off(normal('golden'), 0.09)).toBeLessThan(0.02);
    expect(off(normal('decoy'), 0.15)).toBeLessThan(0.02);
    expect(off(normal('fraud'), 0.56)).toBeLessThan(0.02);
    const wild = share(true);
    expect(off(wild('golden'), 0.22)).toBeLessThan(0.02);
    expect(wild('legit') + wild('decoy')).toBe(0);
  });

  it('starts a five second frenzy on every 25th whack', () => {
    const state = quiet();
    for (let i = 0; i < 24; i++) hit(state, 'fraud');
    expect(state.frenzy).toBe(0);
    expect(hit(state, 'fraud')).toContainEqual({ type: 'frenzy' });
    for (let i = 0; i < 10; i++) hit(state, 'fraud');
    expect(run(state, 4.7)).not.toContainEqual({ type: 'calm' });
    expect(run(state, 0.3)).toContainEqual({ type: 'calm' });
    // The ten whacks made during the frenzy count towards the next one.
    for (let i = 0; i < 14; i++) hit(state, 'fraud');
    expect(state.frenzy).toBe(0);
    expect(hit(state, 'fraud')).toContainEqual({ type: 'frenzy' });
  });

  it('gives the same run for the same seed and whacks', () => {
    const play = (seed: number) => {
      const state = createState(seed);
      for (let i = 0; i < 1800; i++) step(state, i % 20 === 0 ? [i % 9] : []);
      return state;
    };
    expect(play(42)).toEqual(play(42));
    expect(play(42).targets).not.toEqual(play(43).targets);
  });
});
