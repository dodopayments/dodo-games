import { describe, expect, it } from 'vitest';
import { STEP } from '../../engine/loop.ts';
import { createAutoplay } from './autoplay.ts';
import {
  BRICK_W,
  type Brick,
  type BrickKind,
  ballSpeed,
  buildLayer,
  COURT,
  type Controls,
  createState,
  type FirewallEvent,
  LEVELS,
  type PowerUp,
  RULES,
  type State,
  step,
} from './sim.ts';

const idle: Controls = { move: 0, aim: null };

function run(state: State, seconds: number, input: (state: State) => Controls = () => idle) {
  const events: FirewallEvent[] = [];
  for (let t = 0; t < seconds; t += STEP) events.push(...step(state, input(state)));
  return events;
}

const ofType = <T extends FirewallEvent['type']>(events: FirewallEvent[], type: T) =>
  events.filter((e): e is Extract<FirewallEvent, { type: T }> => e.type === type);

/** A court with only the given bricks, each centred on the ball's straight path unless told otherwise. */
function court(kinds: BrickKind[], at: (i: number) => Partial<Brick> = () => ({})): State {
  const state = createState(1);
  const template = state.bricks[0] as Brick;
  const hp = { L: 1, A: 1, S: 2, C: 3, H: 2, X: 1 };
  state.bricks = kinds.map((kind, i) => ({
    ...template,
    id: 900 + i,
    kind,
    x: COURT.w / 2 - BRICK_W / 2,
    y: 4,
    hp: hp[kind],
    shield: kind === 'H' ? 1 : 0,
    ...at(i),
  }));
  state.rng = { a: 1 };
  return state;
}

/** Sends the first ball straight up into the brick at the top of its column, over and over. */
function strike(state: State, times = 1): FirewallEvent[] {
  const events: FirewallEvent[] = [];
  for (let i = 0; i < times; i++) {
    const target = state.bricks[0];
    if (!target) break;
    state.balls = [{ id: 1, x: target.x + BRICK_W / 2, y: target.y + target.h + 0.3, vx: 0, vy: -6 }];
    events.push(...run(state, 0.1));
  }
  return events;
}

function catchPower(state: State, type: PowerUp): FirewallEvent[] {
  state.drops.push({ id: 77, type, x: state.paddle.x, y: RULES.paddleY - 0.1 });
  return step(state, idle);
}

const speedOf = (ball: { vx: number; vy: number } | undefined) => Math.hypot(ball?.vx ?? 0, ball?.vy ?? 0);

describe('Firewall Breaker layers', () => {
  it('builds all nine walls inside the court with the original brick counts', () => {
    const counts = LEVELS.map((_, i) => {
      const state = createState(5);
      buildLayer(state, i + 1);
      for (const brick of state.bricks) {
        expect(brick.x).toBeGreaterThanOrEqual(0);
        expect(brick.x + BRICK_W).toBeLessThanOrEqual(COURT.w + 1e-9);
        expect(brick.y).toBeGreaterThanOrEqual(COURT.h * 0.085 - 1e-9);
        expect(brick.y + brick.h).toBeLessThanOrEqual(COURT.h * 0.46);
      }
      return state.bricks.length;
    });
    expect(counts).toEqual([27, 36, 36, 32, 36, 28, 31, 38, 41]);
  });

  it('slides only the listed rows, by .85 of a brick either way', () => {
    const state = createState(3);
    buildLayer(state, 4);
    const start = structuredClone(state.bricks);
    const reach = new Map<number, number>();
    run(state, 6, (s) => {
      s.balls = [{ id: 1, x: 3.6, y: 7, vx: 0, vy: 0 }];
      for (const brick of s.bricks) {
        const home = COURT.w * 0.008 + brick.col * (BRICK_W + COURT.w * 0.008);
        reach.set(brick.id, Math.max(reach.get(brick.id) ?? 0, Math.abs(brick.x - home)));
      }
      return idle;
    });
    for (const { id, row } of start) {
      const furthest = reach.get(id) ?? 0;
      if (row === 0 || row === 2) expect(furthest / BRICK_W).toBeCloseTo(0.85, 1);
      else expect(furthest).toBe(0);
    }
  });

  it('raises the ball speed by .032 of the court height per layer', () => {
    expect(ballSpeed(1)).toBeCloseTo(6, 5);
    expect(ballSpeed(2)).toBeCloseTo(6.32, 5);
    expect(ballSpeed(5)).toBeCloseTo(7.28, 5);
    const state = createState(1);
    buildLayer(state, 9);
    expect(speedOf(state.balls[0])).toBeCloseTo(8.56, 5);
  });
});

describe('Firewall Breaker bricks', () => {
  it.each([
    ['L', 1, 10],
    ['A', 1, 20],
    ['S', 2, 30],
    ['C', 3, 50],
    ['H', 3, 45],
    ['X', 1, 40],
  ] as const)('%s breaks on hit %i and scores its value times the combo', (kind, hits, value) => {
    const state = court([kind, 'C'], (i) => (i ? { x: 0.1, y: 1 } : {}));
    strike(state, hits - 1);
    expect(state.score).toBe(0);
    const events = strike(state);
    expect(ofType(events, 'break')).toHaveLength(1);
    expect(state.score).toBe(Math.round(value * 1.12));
  });

  it('pops a shield before the block under it loses hit points', () => {
    const state = court(['H']);
    expect(ofType(strike(state), 'shield')).toHaveLength(1);
    expect(state.bricks[0]).toMatchObject({ shield: 0, hp: 2 });
    expect(ofType(strike(state), 'crack')).toHaveLength(1);
    expect(state.bricks[0]).toMatchObject({ shield: 0, hp: 1 });
  });

  it('grows the multiplier by 12% per brick up to twenty, and the paddle resets it', () => {
    const state = court(Array.from({ length: 30 }, () => 'L' as const));
    state.rng = { a: 9 };
    const points = [];
    while (state.bricks.length > 1) {
      points.push(...ofType(strike(state), 'break').map((e) => e.points));
      state.drops = [];
    }
    expect(points.slice(0, 3)).toEqual([11, 12, 14]);
    expect(points[19]).toBe(34);
    expect(points[28]).toBe(34);
    expect(state.combo).toBe(29);
    state.balls = [{ id: 1, x: state.paddle.x, y: RULES.paddleY - 0.2, vx: 0, vy: 6 }];
    expect(ofType(run(state, 0.1), 'paddle')[0]?.combo).toBe(29);
    expect(state.combo).toBe(0);
    expect(state.bestCombo).toBe(29);
  });

  it('sets off neighbours within 1.5 brick sizes, .07 s later, and those set off theirs', () => {
    const size = Math.max(BRICK_W, 1.2);
    const row = [0, 1.4, 2.8, 5].map((reach) => reach * size);
    const state = court(['X', 'X', 'C', 'L'], (i) => ({ x: 0.2, y: 1 + (row[i] ?? 0), h: 1.2 }));
    state.balls = [{ id: 1, x: 0.2 + BRICK_W / 2, y: 0.95, vx: 0, vy: 6 }];
    const seen: { tick: number; id: number; chained: boolean }[] = [];
    for (let i = 0; i < 30; i++) {
      for (const e of ofType(step(state, idle), 'break')) {
        seen.push({ tick: state.tick, id: e.brick.id, chained: e.chained });
      }
      state.balls = [{ id: 1, x: 6, y: 7, vx: 0, vy: 0 }];
    }
    expect(seen.map((s) => [s.id, s.chained])).toEqual([
      [900, false],
      [901, true],
      [902, true],
    ]);
    const [first, second, third] = seen.map((s) => s.tick * STEP) as [number, number, number];
    expect(second - first).toBeGreaterThanOrEqual(0.07);
    expect(second - first).toBeLessThan(0.07 + STEP);
    expect(third - second).toBeCloseTo(second - first, 5);
    expect(state.bricks.map((b) => b.id)).toEqual([903]);
  });
});

describe('Firewall Breaker paddle and ball', () => {
  it('steers the ball by where it lands on the paddle and keeps its speed', () => {
    const bounce = (offset: number) => {
      const state = createState(1);
      const x = state.paddle.x + (offset * state.paddle.w) / 2;
      state.balls = [{ id: 1, x, y: RULES.paddleY - 0.15, vx: 0, vy: 6 }];
      run(state, 0.05);
      return state.balls[0];
    };
    expect(bounce(0)?.vx).toBeCloseTo(0, 5);
    expect(bounce(0.5)?.vx).toBeCloseTo(0.5 * 0.78 * 6, 5);
    expect(bounce(-1)?.vx).toBeCloseTo(-0.78 * 6, 5);
    for (const offset of [0, 0.5, -1]) expect(speedOf(bounce(offset))).toBeCloseTo(6, 5);
  });

  it('crosses 1.5 court widths per second by key and closes in on the pointer', () => {
    const keyed = createState(1);
    run(keyed, 0.2, () => ({ move: 1, aim: null }));
    expect(keyed.paddle.x - COURT.w / 2).toBeCloseTo(0.2 * 1.5 * COURT.w, 0);
    run(keyed, 1, () => ({ move: 1, aim: null }));
    expect(keyed.paddle.x).toBeCloseTo(COURT.w - RULES.paddleW / 2, 5);
    const pointed = createState(1);
    step(pointed, { move: 0, aim: 1.6 });
    expect(pointed.paddle.x).toBeCloseTo(3.6 - (3.6 - 1.6) * (22 / 60), 5);
  });

  it('costs a life and serves again when the last ball drops, and ends after three', () => {
    const state = createState(1);
    const drop = () => {
      state.balls = [{ id: 1, x: 0.5, y: COURT.h + 0.3, vx: 0, vy: 6 }];
      return step(state, idle);
    };
    state.combo = 4;
    expect(drop()).toEqual([{ type: 'miss', left: 2 }]);
    expect(state.balls).toHaveLength(1);
    expect(state.balls[0]?.vy).toBeLessThan(0);
    expect(state.combo).toBe(0);
    drop();
    expect(drop().map((e) => e.type)).toEqual(['miss', 'lost']);
    expect(state.phase).toBe('lost');
  });
});

describe('Firewall Breaker power-ups', () => {
  const oddsOf = (chained: boolean) => {
    let drops = 0;
    for (let seed = 0; seed < 3000; seed++) {
      const state = court(['L', 'L']);
      state.rng = { a: seed * 7919 };
      if (chained) {
        state.chain = [{ brick: 900, in: 0 }];
        step(state, idle);
      } else strike(state);
      drops += state.drops.length;
    }
    return drops / 3000;
  };

  it('drops from 16% of direct breaks and 10% of chained ones', () => {
    expect(oddsOf(false)).toBeCloseTo(0.16, 1);
    expect(oddsOf(false)).toBeGreaterThan(0.14);
    expect(oddsOf(true)).toBeLessThan(0.12);
    expect(oddsOf(true)).toBeGreaterThan(0.08);
  });

  it('widens the paddle 1.6 times for ten seconds', () => {
    const state = court(['C']);
    const events = catchPower(state, 'shield');
    expect(ofType(events, 'power')[0]?.power).toBe('shield');
    expect(state.paddle.w).toBeCloseTo(RULES.paddleW * 1.6, 5);
    const hold = (s: State) => {
      s.balls = [{ id: 1, x: 1, y: 7, vx: 0, vy: 0 }];
      return idle;
    };
    run(state, 9.9, hold);
    expect(state.paddle.w).toBeCloseTo(RULES.paddleW * 1.6, 5);
    run(state, 0.2, hold);
    expect(state.paddle.w).toBeCloseTo(RULES.paddleW, 5);
  });

  it('slows every ball to .6 for eight seconds, once, and also balls served meanwhile', () => {
    const travel = (state: State) => {
      state.balls = [{ id: 1, x: 3, y: 7, vx: 0, vy: -6 }];
      step(state, idle);
      return 7 - (state.balls[0]?.y ?? 0);
    };
    const state = court(['C']);
    const full = travel(state);
    catchPower(state, 'ratelimiter');
    catchPower(state, 'ratelimiter');
    expect(travel(state) / full).toBeCloseTo(0.6, 5);
    run(state, 8);
    expect(travel(state) / full).toBeCloseTo(1, 5);
  });

  it('adds a ball going the other way, and only losing the last one costs a life', () => {
    const state = court(['C']);
    state.balls = [{ id: 1, x: 3, y: 7, vx: 2, vy: -5 }];
    catchPower(state, 'twofa');
    expect(state.balls).toHaveLength(2);
    expect(state.balls[1]?.vx).toBe(-2);
    expect(state.balls[1]?.vy).toBeLessThan(0);
    state.balls[1] = { id: 2, x: 0.5, y: COURT.h + 0.4, vx: 0, vy: 6 };
    step(state, idle);
    expect(state.balls).toHaveLength(1);
    expect(state.lives).toBe(3);
  });
});

describe('Firewall Breaker runs', () => {
  it('rates a layer by lives lost and best combo', () => {
    const rate = (combo: number, losses: number) => {
      const state = court(['L']);
      state.layerCombo = combo;
      state.layerLosses = losses;
      return ofType(strike(state), 'clear')[0]?.stars;
    };
    expect(rate(0, 1)).toBe(1);
    expect(rate(9, 1)).toBe(1);
    expect(rate(5, 0)).toBe(2);
    expect(rate(6, 0)).toBe(3);
  });

  it('builds the next layer .85 s after a clear and drops timed effects', () => {
    const state = court(['L']);
    state.wide = state.slow = 5;
    state.level = 3;
    expect(ofType(strike(state), 'clear')[0]).toMatchObject({ level: 3 });
    expect(state.balls).toEqual([]);
    expect(run(state, 0.7)).toEqual([]);
    expect(run(state, 0.2)).toContainEqual({ type: 'layer', level: 4 });
    expect(state).toMatchObject({ level: 4, wide: 0, slow: 0, combo: 0, layerCombo: 0 });
    expect(state.balls).toHaveLength(1);
  });

  it('is won by clearing layer nine', () => {
    const state = court(['L']);
    state.level = 9;
    expect(strike(state).map((e) => e.type)).toEqual(expect.arrayContaining(['clear', 'won']));
    expect(state.phase).toBe('won');
  });

  it('can be played from the first layer to the last without the ball ever getting stuck', () => {
    let won = 0;
    for (const seed of [1, 2, 3]) {
      const state = createState(seed);
      // Plenty of lives: this is about reaching the end, not about skill.
      state.lives = 99;
      const autoplay = createAutoplay();
      run(state, 900, (s) => (s.phase === 'play' ? autoplay(s) : idle));
      if (state.phase === 'won') won++;
    }
    expect(won).toBe(3);
  });

  it('gives the same run for the same seed and input', () => {
    const play = () => {
      const state = createState(42);
      run(state, 40, createAutoplay());
      return state;
    };
    const first = play();
    expect(first).toEqual(play());
    expect(first.score).toBeGreaterThan(200);
  });
});
