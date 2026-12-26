import { describe, expect, it } from 'vitest';
import { STEP } from '../../engine/loop.ts';
import { autoplay } from './autoplay.ts';
import { type Controls, createState, DODO_H, type Obstacle, RULES, type State, step } from './sim.ts';

const WIDE = { w: 16, h: 10 };
const idle: Controls = { jumps: 0, jumpHeld: false, duck: false };

function quiet(seed = 1): State {
  const state = createState(seed, WIDE);
  state.obstacleIn = state.coinIn = Infinity;
  return state;
}

function obstacle(state: State, kind: Obstacle['kind'], over: Partial<Obstacle> = {}): Obstacle {
  const base = { id: 99, kind, x: state.dodo.x + 2, y: 0, w: 0.575, h: 2, passed: false, gap: Infinity };
  const made = { ...base, ...over };
  state.obstacles.push(made);
  return made;
}

function run(state: State, seconds: number, input: (state: State, t: number) => Controls = () => idle) {
  const events = [];
  for (let t = 0; t < seconds; t += STEP) events.push(...step(state, input(state, t)));
  return events;
}

const peak = (held: boolean, field = WIDE) => {
  const state = quiet();
  state.field = field;
  let top = 0;
  run(state, 2, (s, t) => {
    top = Math.max(top, s.dodo.y);
    return { jumps: t === 0 ? 1 : 0, jumpHeld: held, duck: false };
  });
  return top;
};

describe('Dodo Dash rules', () => {
  it('speeds up by .009 of the width per second and earns a point per metre', () => {
    const state = quiet();
    run(state, 10);
    expect(state.speed).toBeCloseTo(0.42 + 0.09, 3);
    // Average speed over the ten seconds, at 30 metres per second for speed 1.
    expect(state.distance).toBeCloseTo(30 * 10 * 0.465, 0);
    expect(state.score).toBeCloseTo(state.distance, 6);
  });

  it('jumps higher while the key is held, as the original did', () => {
    // v^2 / 2g with the original's 1.34 H/s and 2.7 H/s^2, gravity scaled by .44 while held.
    expect(peak(false)).toBeCloseTo(3.33, 0);
    expect(peak(true)).toBeCloseTo(7.56, 0);
  });

  it('needs 1000 m before a second jump works', () => {
    const jumpTwice = (state: State) =>
      run(state, 0.5, (_, t) => ({ ...idle, jumps: t === 0 || Math.abs(t - 0.2) < STEP / 2 ? 1 : 0 })).filter(
        (e) => e.type === 'jump',
      );
    expect(jumpTwice(quiet())).toHaveLength(1);
    const far = quiet();
    far.distance = RULES.doubleJumpAt;
    step(far, idle);
    expect(far.doubleJump).toBe(true);
    expect(jumpTwice(far)).toHaveLength(2);
  });

  it('ends the run on contact and stops scoring', () => {
    const state = quiet();
    obstacle(state, 'cactus');
    const events = run(state, 1);
    expect(events).toContainEqual({ type: 'crash', kind: 'cactus' });
    const { score } = state;
    run(state, 1);
    expect(state.score).toBe(score);
  });

  it('lets a ducking dodo pass under an invoice that hits a standing one', () => {
    const low = { y: DODO_H * 1.55 - 0.675, w: 1.1, h: 0.675 };
    const standing = quiet();
    obstacle(standing, 'invoice', low);
    run(standing, 1);
    expect(standing.phase).toBe('crashed');
    const ducking = quiet();
    obstacle(ducking, 'invoice', low);
    run(ducking, 1, () => ({ ...idle, duck: true }));
    expect(ducking.phase).toBe('run');
  });

  it('pays 60 for a near miss and nothing for a wide one', () => {
    const bonus = (h: number) => {
      const state = quiet();
      obstacle(state, 'cactus', { h, x: state.dodo.x + 4.5 });
      const events = run(state, 1.5, (_, t) => ({ jumps: t === 0 ? 1 : 0, jumpHeld: true, duck: false }));
      expect(state.phase).toBe('run');
      return events.some((e) => e.type === 'nearMiss');
    };
    expect(bonus(1)).toBe(false);
    expect(bonus(5)).toBe(true);
  });

  it('pulls coins in while the magnet is on', () => {
    const collected = (magnet: number) => {
      const state = quiet();
      state.magnet = magnet;
      state.pickups.push({ id: 5, magnet: false, x: state.dodo.x + 4, y: 4 });
      run(state, 1);
      return state.coins;
    };
    expect(collected(0)).toBe(0);
    expect(collected(RULES.magnetSeconds)).toBe(1);
  });

  it('celebrates every 500 m with a small speed boost', () => {
    const state = quiet();
    state.distance = 499.99;
    const { speed } = state;
    const events = step(state, idle);
    expect(events).toContainEqual({ type: 'milestone', metres: 500 });
    expect(state.speed - speed).toBeCloseTo(RULES.milestoneSpeed, 3);
  });

  it('keeps boulders and invoices out of the opening stretch', () => {
    const seen = new Map<string, number>();
    for (let seed = 1; seed < 60; seed++) {
      const state = createState(seed, WIDE);
      while (state.distance < 200) {
        state.obstacles = [];
        const before = state.nextId;
        step(state, idle);
        for (const o of state.obstacles) {
          if (o.id >= before) seen.set(o.kind, Math.min(seen.get(o.kind) ?? Infinity, state.distance));
        }
      }
    }
    expect(seen.get('boulder')).toBeGreaterThan(60);
    expect(seen.get('invoice')).toBeGreaterThan(120);
    expect(seen.get('cactus')).toBeLessThan(60);
  });

  it('gives the same run for the same seed and input', () => {
    const play = () => {
      const state = createState(42, WIDE);
      run(state, 20, autoplay);
      return state;
    };
    expect(play()).toEqual(play());
  });

  it('can be survived for a minute on a wide screen and on a phone', () => {
    for (const field of [
      { w: 17.8, h: 10 },
      { w: 10, h: 10 },
    ]) {
      const longest = [1, 2, 3, 4].map((seed) => {
        const state = createState(seed, field);
        run(state, 60, autoplay);
        return state.distance;
      });
      expect(Math.max(...longest)).toBeGreaterThan(1000);
    }
  });
});
