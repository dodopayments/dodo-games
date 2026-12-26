import { describe, expect, it } from 'vitest';
import { autoplay } from './autoplay.ts';
import {
  BALL_R,
  type Ball,
  COURT_W,
  type Controls,
  createState,
  type Level,
  MERCHANT_Y,
  PADDLE_W,
  type PongEvent,
  type PowerUp,
  PROCESSOR_Y,
  type State,
  step,
} from './sim.ts';

const still: Controls = { axis: 0, aim: null };

function run(state: State, seconds: number, input: (state: State) => Controls = () => still): PongEvent[] {
  const events: PongEvent[] = [];
  for (let i = 0; i < Math.round(seconds * 60); i++) events.push(...step(state, input(state)));
  return events;
}

/** Open play with one ball and no pickups on the way. */
function rally(ball: Partial<Ball>, level: Level = 'growth'): { state: State; ball: Ball } {
  const state = createState(1, level);
  state.phase = 'rally';
  state.pickupIn = Infinity;
  const made = { id: 90, x: COURT_W / 2, y: 0.5, vx: 0, vy: 0, curve: 0, ...ball };
  state.balls = [made];
  return { state, ball: made };
}

/** Plays one return off the merchant's paddle, met `offset` of the way from its middle to its edge. */
function returned(offset: number, hits = 0) {
  const { state, ball } = rally({ y: MERCHANT_Y - BALL_R - 0.005, vy: 0.62 });
  state.rally = hits;
  ball.x = state.player.x + state.player.w / 2 + (offset * state.player.w) / 2;
  const events = step(state, still);
  expect(events).toContainEqual(expect.objectContaining({ type: 'hit', side: 'player' }));
  return { state, ball, speed: Math.hypot(ball.vx, ball.vy) };
}

/** Sends the ball past one side with no paddle in the way. */
function scorePoint(state: State, side: 'player' | 'ai'): PongEvent[] {
  state.phase = 'rally';
  state.pickupIn = Infinity;
  const y = side === 'player' ? -BALL_R : 1 + BALL_R;
  state.balls = [{ id: 91, x: COURT_W / 2, y, vx: 0, vy: side === 'player' ? -0.62 : 0.62, curve: 0 }];
  return step(state, still);
}

function take(kind: PowerUp, seed = 1) {
  const { state, ball } = rally({ x: 0.3, y: 0.5, vy: -0.62 });
  state.rng.a = seed;
  state.pickup = { id: 80, kind, x: 0.3, y: 0.49 };
  const events = step(state, still);
  expect(events).toContainEqual(expect.objectContaining({ type: 'powerUp', kind }));
  return { state, ball };
}

describe('serve', () => {
  it('counts down for a second with the ball held still, then launches within .35 rad of straight', () => {
    const directions = new Set<number>();
    for (let seed = 1; seed <= 20; seed++) {
      const state = createState(seed, 'growth');
      const waiting = run(state, 0.95);
      expect(state.balls[0]).toMatchObject({ x: COURT_W / 2, y: 0.5, vx: 0, vy: 0 });
      expect(waiting.map((e) => e.type)).toEqual(['tick', 'tick']);
      expect(state.serveCount).toBe(1);
      expect(run(state, 0.1).filter((e) => e.type === 'serve')).toHaveLength(1);
      const [ball] = state.balls;
      if (!ball) throw new Error('no ball');
      expect(Math.hypot(ball.vx, ball.vy)).toBeCloseTo(0.62, 6);
      expect(Math.abs(ball.vx)).toBeLessThanOrEqual(0.62 * Math.sin(0.35) + 1e-9);
      directions.add(Math.sign(ball.vy));
    }
    expect(directions).toEqual(new Set([1, -1]));
  });
});

describe('rally', () => {
  it('turns the ball by where it meets the paddle', () => {
    expect(returned(0).ball.vx).toBeCloseTo(0, 6);
    const half = returned(0.5);
    expect(half.ball.vx).toBeCloseTo(0.5 * 0.85 * 0.62, 6);
    expect(half.ball.vy).toBeLessThan(0);
    // The ball's own radius past the edge still counts, at the edge's angle.
    expect(returned(-1.1).ball.vx).toBeCloseTo(-0.85 * 0.62, 6);
  });

  it('speeds up with every hit until 18, topping out at 2.35 times the serve', () => {
    expect(returned(0.4, 0).speed).toBeCloseTo(0.62, 6);
    expect(returned(0.4, 9).speed).toBeCloseTo(0.62 * 1.675, 6);
    expect(returned(0.4, 18).speed).toBeCloseTo(0.62 * 2.35, 6);
    expect(returned(0.4, 40).speed).toBeCloseTo(0.62 * 2.35, 6);
  });

  it('settles $100 per hit, times one more for every four hits', () => {
    expect(returned(0, 0).state.settled).toBe(100);
    expect(returned(0, 2).state.settled).toBe(100);
    expect(returned(0, 3).state.settled).toBe(200);
    expect(returned(0, 11).state.settled).toBe(400);
  });

  it('bounces off the side walls and keeps its speed', () => {
    const { state, ball } = rally({ x: BALL_R + 0.002, vx: -0.4, vy: 0.3 });
    expect(step(state, still)).toContainEqual(expect.objectContaining({ type: 'wall' }));
    expect(ball).toMatchObject({ x: BALL_R, vx: 0.4, vy: 0.3 });
  });

  it('keeps the longest rally when a point ends', () => {
    const { state } = returned(0, 6);
    scorePoint(state, 'ai');
    expect(state).toMatchObject({ rally: 0, bestRally: 7 });
  });
});

describe('the paddle', () => {
  it('crosses 1.35 court widths a second on the keys and stops at the edge', () => {
    const state = createState(1, 'growth');
    const from = state.player.x;
    run(state, 0.2, () => ({ axis: 1, aim: null }));
    expect(state.player.x - from).toBeCloseTo(1.35 * COURT_W * 0.2, 6);
    run(state, 1, () => ({ axis: 1, aim: null }));
    expect(state.player.x).toBeCloseTo(COURT_W - PADDLE_W, 6);
  });

  it('glides to the pointer instead of jumping', () => {
    const state = createState(1, 'growth');
    const from = state.player.x + PADDLE_W / 2;
    step(state, { axis: 0, aim: 0.15 });
    expect(state.player.x + PADDLE_W / 2).toBeCloseTo(from + (0.15 - from) * 0.3, 6);
    run(state, 0.8, () => ({ axis: 0, aim: 0.15 }));
    expect(state.player.x + PADDLE_W / 2).toBeCloseTo(0.15, 3);
  });
});

describe('power-ups', () => {
  it('appears after 5 to 8 seconds of open play and then every 7 to 11, near the net', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { state } = rally({ x: 0.1 });
      const fresh = createState(seed, 'growth');
      state.rng = fresh.rng;
      state.pickupIn = fresh.pickupIn;
      const wait = () => {
        const from = state.tick;
        while (!state.pickup) step(state, still);
        return (state.tick - from) / 60;
      };
      const first = wait();
      expect(first).toBeGreaterThan(4.98);
      expect(first).toBeLessThan(8.05);
      expect(Math.abs((state.pickup?.y ?? 0) - 0.5)).toBeLessThanOrEqual(0.08);
      expect(Math.abs((state.pickup?.x ?? 0) - COURT_W / 2)).toBeLessThanOrEqual(COURT_W / 4);
      state.pickup = null;
      const second = wait();
      expect(second).toBeGreaterThan(6.98);
      expect(second).toBeLessThan(11.05);
    }
  });

  it('does not count towards the next pickup during a serve or while one is active', () => {
    const serving = createState(3, 'growth');
    const due = serving.pickupIn;
    run(serving, 0.9);
    expect(serving.pickupIn).toBe(due);
    const { state } = take('extend');
    state.pickupIn = 1;
    run(state, 0.5);
    expect(state.pickupIn).toBe(1);
  });

  it('Batch Settlement splits off two balls, and only the last one out settles the point', () => {
    const { state } = take('multiball');
    expect(state.balls).toHaveLength(3);
    const [, left, right] = state.balls;
    expect(left?.vx).toBeCloseTo(-0.62 * Math.sin(0.5), 6);
    expect(right?.vx).toBeCloseTo(0.62 * Math.sin(0.5), 6);
    expect(Math.max(...state.balls.map((b) => b.vy))).toBeLessThan(0);

    const lone = { id: 5, x: 0.05, y: 0.5, vx: 0, vy: 0, curve: 0 };
    state.balls = [lone, { ...lone, id: 6, x: 0.6, y: 1 + BALL_R, vy: 0.62 }];
    expect(step(state, still)).toEqual([expect.objectContaining({ type: 'out', past: 'player' })]);
    expect([state.player.score, state.ai.score, state.phase]).toEqual([0, 0, 'rally']);
    Object.assign(lone, { y: -BALL_R, vy: -0.62 });
    expect(step(state, still)).toContainEqual({ type: 'point', side: 'player' });
    expect([state.player.score, state.ai.score]).toEqual([1, 0]);
  });

  it('Limit Increase widens the paddle 1.7 times for 8.5 seconds', () => {
    const { state, ball } = take('extend');
    ball.vy = 0;
    expect(state.player.w).toBeCloseTo(PADDLE_W * 1.7, 6);
    run(state, 8.4);
    expect(state.player.w).toBeCloseTo(PADDLE_W * 1.7, 6);
    run(state, 0.2);
    expect(state.player.w).toBeCloseTo(PADDLE_W, 6);
    expect(state.active).toBeNull();
  });

  it('Smart Routing bends the ball either way, and stops when the point ends', () => {
    const bends = new Set<number>();
    for (let seed = 1; seed <= 12; seed++) {
      const { state, ball } = take('curve', seed);
      const before = ball.vx;
      run(state, 0.25);
      expect(Math.abs(ball.vx - before)).toBeCloseTo(0.15 * 0.25, 6);
      bends.add(Math.sign(ball.vx - before));
      scorePoint(state, 'ai');
      expect(state.active).toBeNull();
      expect(state.balls.every((b) => b.curve === 0)).toBe(true);
    }
    expect(bends).toEqual(new Set([1, -1]));
  });
});

describe('the match', () => {
  it('goes to 11 but needs a two-point lead', () => {
    const state = createState(1, 'growth');
    state.player.score = 10;
    state.ai.score = 10;
    scorePoint(state, 'player');
    expect(state.phase).toBe('serve');
    scorePoint(state, 'ai');
    scorePoint(state, 'ai');
    expect(state.phase).toBe('serve');
    expect(scorePoint(state, 'ai')).toContainEqual({ type: 'over', winner: 'ai' });
    expect([state.phase, state.player.score, state.ai.score]).toEqual(['over', 11, 13]);
    const { settled, balls } = structuredClone(state);
    run(state, 1);
    expect(state).toMatchObject({ settled, balls, phase: 'over' });
  });

  it('slows the ball to half speed on match point, but not the paddle', () => {
    const travel = (player: number, ai: number) => {
      const { state, ball } = rally({ y: 0.2, vy: 0.2 });
      Object.assign(state.player, { score: player });
      Object.assign(state.ai, { score: ai });
      run(state, 2);
      const from = ball.y;
      const paddle = state.player.x;
      run(state, 0.1, () => ({ axis: 1, aim: null }));
      expect(state.player.x - paddle).toBeCloseTo(1.35 * COURT_W * 0.1, 6);
      return ball.y - from;
    };
    expect(travel(9, 3)).toBeCloseTo(0.02, 4);
    expect(travel(10, 10)).toBeCloseTo(0.02, 4);
    expect(travel(10, 3)).toBeCloseTo(0.01, 4);
    expect(travel(10, 11)).toBeCloseTo(0.01, 4);
  });
});

describe('the processor', () => {
  it('never moves faster than its level allows', () => {
    for (const [level, speed] of [
      ['starter', 0.42],
      ['growth', 0.62],
      ['enterprise', 0.92],
    ] as const) {
      const { state } = rally({ x: COURT_W - 0.02, y: 0.9 }, level);
      state.ai.x = 0;
      state.ai.aim = COURT_W;
      run(state, 0.3);
      expect(state.ai.x).toBeCloseTo(speed * COURT_W * 0.3, 6);
    }
  });

  it('returns more balls the higher the level', () => {
    const share = (level: Level) => {
      let back = 0;
      for (let seed = 1; seed <= 300; seed++) {
        const { state } = rally({ x: 0.1, y: MERCHANT_Y - 0.02, vx: 0.55, vy: -0.5 }, level);
        state.rng.a = seed * 7919;
        while (state.phase === 'rally' && state.rally === 0) step(state, still);
        back += state.rally;
      }
      return back / 300;
    };
    const [starter, growth, enterprise] = [share('starter'), share('growth'), share('enterprise')];
    expect(growth).toBeGreaterThan(starter + 0.1);
    expect(enterprise).toBeGreaterThan(growth + 0.1);
  });

  it('sends returns from the near edge of its own paddle', () => {
    const { state, ball } = rally({ y: PROCESSOR_Y + BALL_R + 0.005, vy: -0.62 });
    expect(step(state, still)).toContainEqual(expect.objectContaining({ type: 'hit', side: 'ai' }));
    expect(ball.y).toBeCloseTo(PROCESSOR_Y + BALL_R, 6);
    expect(ball.vy).toBeGreaterThan(0);
  });
});

describe('whole matches', () => {
  const play = (seed: number, input: (state: State) => Controls, level: Level = 'growth') => {
    const state = createState(seed, level);
    while (state.phase !== 'over' && state.tick < 60 * 900) step(state, input(state));
    return state;
  };

  it('are the same for the same seed and input', () => {
    expect(play(42, autoplay)).toEqual(play(42, autoplay));
    expect(play(42, autoplay)).not.toEqual(play(43, autoplay));
  });

  it('can be won on Growth and are lost from the corner', () => {
    const won = [1, 2, 3, 4, 5, 6].filter((seed) => {
      const { player, ai } = play(seed, autoplay);
      return player.score > ai.score;
    });
    expect(won.length).toBeGreaterThanOrEqual(5);
    const idle = play(7, () => ({ axis: -1, aim: null }));
    expect(idle.ai.score).toBe(11);
  });
});
