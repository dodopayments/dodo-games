import { describe, expect, it } from 'vitest';
import { autoplay } from './autoplay.ts';
import {
  createState,
  DODO_R,
  DODO_X,
  edges,
  type FlappyEvent,
  type Pipe,
  type PipeMode,
  RULES,
  type State,
  step,
} from './sim.ts';

const DESKTOP = { w: 1280, h: 800 };
const PHONE = { w: 390, h: 844 };
const FIELDS = [
  ['1280x800', DESKTOP],
  ['390x844', PHONE],
] as const;
const glide = { flap: false };

/** A run with no pipes on the way and the dodo held level, so one thing can be looked at. */
function quiet(field = DESKTOP, seed = 1): State {
  const state = createState(seed, { ...field });
  state.sinceSpawn = -Infinity;
  return state;
}

function hover(state: State, y = state.field.h / 2): FlappyEvent[] {
  state.dodo.y = y;
  state.dodo.vy = -RULES.gravity;
  return step(state, glide);
}

function addPipe(state: State, mode: PipeMode, over: Partial<Pipe> = {}): Pipe {
  const pipe: Pipe = {
    id: state.nextId++,
    mode,
    x: DODO_X + 100,
    top: 270,
    gap: 260,
    eyes: false,
    passed: false,
    warned: false,
    offsetX: 0,
    offsetY: 0,
    dropY: 0,
    chompY: 0,
    ...over,
  };
  state.pipes.push(pipe);
  return pipe;
}

/** Puts a pipe one step short of being passed, with the dodo in the middle of its gap. */
function passOne(state: State, mode: PipeMode = 'normal', y = 400): FlappyEvent[] {
  state.pipes = [];
  addPipe(state, mode, { x: DODO_X - RULES.pipeWidth + 1 });
  return hover(state, y);
}

const remarks = (events: FlappyEvent[]) => events.flatMap((e) => (e.type === 'pass' ? [e.remark] : []));

describe('Flappy Dodo rules', () => {
  it('falls and flaps on the original numbers', () => {
    const state = quiet();
    state.dodo.y = 200;
    for (let i = 0; i < 10; i++) step(state, glide);
    // .4 * (1 + 2 + ... + 10)
    expect(state.dodo.y).toBeCloseTo(222, 6);
    step(state, { flap: true });
    expect(state.dodo.vy).toBeCloseTo(-7.1, 6);
    let top = Infinity;
    for (let i = 0; i < 30; i++) {
      step(state, glide);
      top = Math.min(top, state.dodo.y);
    }
    expect(222 - top).toBeCloseTo(66.6, 1);
  });

  it('caps the fall after moving, so a long drop covers 8.4 px a step', () => {
    const state = quiet();
    state.dodo.y = 100;
    for (let i = 0; i < 40; i++) step(state, glide);
    const { y } = state.dodo;
    step(state, glide);
    expect(state.dodo.y - y).toBeCloseTo(8.4, 6);
  });

  it('stops at the top of the field and ends the run on the ground', () => {
    const state = quiet();
    state.dodo.y = 30;
    step(state, { flap: true });
    expect(state.dodo).toEqual({ y: DODO_R, vy: 0 });
    expect(state.phase).toBe('fly');
    state.dodo.y = DESKTOP.h - RULES.ground - DODO_R - 0.1;
    expect(step(state, glide)).toContainEqual({ type: 'crash', into: 'ground' });
    expect(state.phase).toBe('crashed');
  });

  it.each(FIELDS)('gets faster and tighter every five points at %s', (_, field) => {
    const state = quiet(field);
    const curve = new Map<number, [number, number]>([[0, [state.speed, state.gap]]]);
    while (state.score < 80) {
      passOne(state);
      curve.set(state.score, [state.speed, state.gap]);
    }
    expect(curve.get(0)).toEqual([6, 260]);
    expect(curve.get(4)).toEqual([6, 260]);
    expect(curve.get(5)).toEqual([6.5, 250]);
    expect(curve.get(15)).toEqual([7.5, 230]);
    expect(curve.get(60)).toEqual([12, 140]);
    expect(curve.get(65)).toEqual([12, 130]);
    expect(curve.get(80)).toEqual([12, 130]);
  });

  it.each(FIELDS)('places pipes as the original did at %s', (_, field) => {
    const state = createState(5, { ...field });
    hover(state);
    const [first] = state.pipes;
    expect(first).toMatchObject({ x: field.w - 6, top: field.h / 2 - 130, gap: 260 });
    const lowest = field.h - 80 - 260 - 50;
    const tops = [first?.top ?? 0];
    const born = [state.tick];
    let id = 1;
    while (tops.length < 300) {
      for (const pipe of state.pipes) pipe.passed = true;
      const nearest = state.pipes.find((pipe) => pipe.x + RULES.pipeWidth > DODO_X - DODO_R);
      hover(state, (nearest?.top ?? 0) + 130);
      const newest = state.pipes.at(-1);
      if (!newest || newest.id === id) continue;
      id = newest.id;
      tops.push(newest.top);
      born.push(state.tick);
    }
    // 350 px at 6 px a step.
    expect(born.slice(1).map((tick, i) => tick - (born[i] ?? 0))).toEqual(Array(299).fill(59));
    expect(Math.min(...tops)).toBeGreaterThanOrEqual(50);
    expect(Math.max(...tops)).toBeLessThanOrEqual(lowest);
    const jumps = tops.slice(1).map((top, i) => Math.abs(top - (tops[i] ?? 0)));
    expect(Math.max(...jumps)).toBeLessThanOrEqual(220);
    expect(Math.max(...jumps)).toBeGreaterThan(180);
  });

  it('keeps special pipes away until the score is above 5, then rolls the original odds', () => {
    const roll = (score: number) => {
      const seen: Record<PipeMode, number> = {
        normal: 0,
        ghost: 0,
        wiggle_v: 0,
        wiggle_h: 0,
        drop: 0,
        chomp: 0,
      };
      const state = createState(9, DESKTOP);
      state.score = score;
      for (let i = 0; i < 6000; i++) {
        state.sinceSpawn = RULES.pipeEvery;
        state.pipes = [];
        hover(state);
        for (const pipe of state.pipes) seen[pipe.mode] += 1 / 6000;
      }
      return seen;
    };
    expect(roll(5).normal).toBeCloseTo(1, 6);
    const odds = roll(6);
    expect(odds.normal).toBeCloseTo(0.55, 1);
    expect(odds.drop).toBeCloseTo(0.08, 1.5);
    expect(odds.chomp).toBeCloseTo(0.07, 1.5);
    expect(odds.ghost).toBeCloseTo(0.07, 1.5);
    expect(odds.wiggle_v).toBeCloseTo(0.13, 1.5);
    expect(odds.wiggle_h).toBeCloseTo(0.1, 1.5);
  });

  it('moves each kind of pipe its own way', () => {
    const reach = (mode: PipeMode) => {
      const state = quiet();
      state.speed = 0;
      const pipe = addPipe(state, mode, { x: DODO_X + 600 });
      const still = edges(pipe);
      const most = { left: 0, top: 0, bottom: 0 };
      for (let i = 0; i < 200; i++) {
        hover(state);
        const now = edges(pipe);
        for (const side of ['left', 'top', 'bottom'] as const)
          most[side] = Math.max(most[side], Math.round(Math.abs(now[side] - still[side])));
      }
      return most;
    };
    expect(reach('normal')).toEqual({ left: 0, top: 0, bottom: 0 });
    expect(reach('ghost')).toEqual({ left: 0, top: 0, bottom: 0 });
    expect(reach('wiggle_v')).toEqual({ left: 0, top: 35, bottom: 35 });
    expect(reach('wiggle_h')).toEqual({ left: 20, top: 0, bottom: 0 });
    expect(reach('drop')).toEqual({ left: 0, top: 40, bottom: 0 });
    expect(reach('chomp')).toEqual({ left: 0, top: 0, bottom: 0 });
  });

  it('closes chomp pipes while the dodo is near and opens them slowly after', () => {
    const state = quiet();
    state.speed = 0;
    const pipe = addPipe(state, 'chomp', { x: DODO_X + 199 });
    const events: FlappyEvent[] = [];
    for (let i = 0; i < 18; i++) events.push(...hover(state));
    expect(edges(pipe)).toMatchObject({ top: 270 + 36, bottom: 530 - 36 });
    expect(events.filter((e) => e.type === 'bite')).toHaveLength(3);
    hover(state);
    expect(pipe.chompY).toBe(36);
    pipe.x = DODO_X - RULES.pipeWidth;
    pipe.passed = true;
    for (let i = 0; i < 10; i++) hover(state);
    expect(pipe.chompY).toBe(26);
  });

  it('warns about a chargeback once, 280 px ahead', () => {
    const state = quiet();
    addPipe(state, 'drop', { x: DODO_X + 300 });
    const warnings: number[] = [];
    for (let i = 0; i < 30; i++) {
      if (hover(state).some((e) => e.type === 'warn')) warnings.push(i);
    }
    // 300 px is 4 steps away from being closer than 280 at 6 px a step.
    expect(warnings).toEqual([4]);
  });

  it('forgives 4 px at the pipes', () => {
    const outcome = (y: number) => {
      const state = quiet();
      addPipe(state, 'normal', { x: DODO_X });
      hover(state, y);
      return state.phase;
    };
    expect(outcome(270 + 20.5)).toBe('fly');
    expect(outcome(270 + 19.5)).toBe('crashed');
    expect(outcome(530 - 20.5)).toBe('fly');
    expect(outcome(530 - 19.5)).toBe('crashed');
  });

  it('scores when the pipe is behind the middle of the dodo, once', () => {
    const state = quiet();
    addPipe(state, 'normal', { x: DODO_X - RULES.pipeWidth + 13 });
    hover(state);
    hover(state);
    expect(state.score).toBe(0);
    hover(state);
    expect(state.score).toBe(1);
    hover(state);
    expect(state.score).toBe(1);
  });

  it('keeps the score a run ended with', () => {
    const state = quiet();
    state.score = 7;
    addPipe(state, 'normal', { x: DODO_X });
    hover(state, 100);
    expect(state.phase).toBe('crashed');
    for (let i = 0; i < 200; i++) step(state, { flap: true });
    expect(state.score).toBe(7);
    expect(state.dodo.y).toBe(DESKTOP.h - RULES.ground - DODO_R);
  });

  it('rains for three seconds after each level-up', () => {
    const state = quiet();
    for (let i = 0; i < 4; i++) passOne(state);
    expect(state.rain).toBe(0);
    expect(passOne(state)).toContainEqual({ type: 'levelUp' });
    let wet = 0;
    while (state.rain > 0) {
      hover(state);
      wet++;
    }
    expect(wet).toBe(180);
  });

  it('lets the rain run out after a crash', () => {
    const state = quiet();
    state.score = 4;
    passOne(state);
    addPipe(state, 'normal', { x: DODO_X });
    hover(state, 100);
    expect(state.phase).toBe('crashed');
    expect(state.rain).toBeGreaterThan(0);
    for (let i = 0; i < 180; i++) step(state, glide);
    expect(state.rain).toBe(0);
  });

  it('picks what to say about a pipe the way the original did', () => {
    const said = (mode: PipeMode, y: number, score = 1) => {
      const counts: Record<string, number> = {};
      const state = quiet();
      for (let i = 0; i < 1500; i++) {
        state.score = score - 1;
        for (const remark of remarks(passOne(state, mode, y))) {
          counts[String(remark)] = (counts[String(remark)] ?? 0) + 1;
        }
      }
      return counts;
    };
    expect(said('drop', 400)).toEqual({ chargebackWon: 1500 });
    expect(said('chomp', 400)).toEqual({ hostileAvoided: 1500 });
    // The top edge is at 270 and the dodo reaches 24 px up: 29 px clear is close, 31 px is not.
    expect(said('normal', 270 + 24 + 29)).toEqual({ closeCall: 1500 });
    expect(said('normal', 270 + 24 + 29, 5)).toEqual({ closeCall: 1500 });
    const snug = said('normal', 270 + 24 + 31);
    expect(Object.keys(snug).sort()).toEqual(['normal', 'null']);
    expect((snug.normal ?? 0) / 1500).toBeCloseTo(0.3, 1);
    const roomy = said('normal', 400);
    expect((roomy.easy ?? 0) / 1500).toBeCloseTo(0.3, 1);
    expect((roomy.normal ?? 0) / 1500).toBeCloseTo(0.21, 1);
    expect(said('normal', 400, 5)).toEqual({ null: 1500 });
  });

  it('gives the same run for the same seed and input, and another run for another seed', () => {
    const play = (seed: number) => {
      const state = createState(seed, { ...DESKTOP });
      const events: FlappyEvent[] = [];
      while (state.tick < 1500) events.push(...step(state, autoplay(state)));
      return { state, events };
    };
    expect(play(42)).toEqual(play(42));
    expect(play(42)).not.toEqual(play(43));
  });

  it.each([...FIELDS, ['360x640', { w: 360, h: 640 }] as const])(
    'can be flown well past the first special pipes at %s',
    (_, field) => {
      const scores = Array.from({ length: 10 }, (_, seed) => {
        const state = createState(seed, { ...field });
        while (state.phase === 'fly' && state.score < 16) step(state, autoplay(state));
        return state.score;
      });
      expect(scores.filter((score) => score === 16).length, scores.join(' ')).toBeGreaterThanOrEqual(9);
    },
  );
});
