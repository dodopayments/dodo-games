import { describe, expect, it } from 'vitest';
import { createState, type SnakeEvent, type State, same, step, stepMs, type Turn } from './sim.ts';

/** A run with nothing on the grid but the chain, which starts at (8,10) heading right. */
function empty(seed = 1): State {
  const state = createState(seed);
  state.voids = [];
  state.food = { id: 900, x: 0, y: 0 };
  state.goldenIn = 1e9;
  return state;
}

/** Plays until the chain has moved one cell, or has died. */
function advance(state: State, ...turns: Turn[]): SnakeEvent[] {
  const { steps } = state;
  const events = step(state, turns);
  while (state.steps === steps && state.phase === 'play') events.push(...step(state, []));
  return events;
}

function wait(state: State, seconds: number): SnakeEvent[] {
  const events: SnakeEvent[] = [];
  for (let i = 0; i < Math.round(seconds * 60); i++) events.push(...step(state, []));
  return events;
}

const inFront = (state: State) => ({ x: state.links[0].x + 1, y: state.links[0].y });

/** Eats payments by walking in a small loop, so any number fits on the grid. */
function eat(state: State, count: number): SnakeEvent[] {
  const events: SnakeEvent[] = [];
  const loop: Turn[] = ['up', 'left', 'down', 'right'];
  for (let i = 0; i < count; i++) {
    const turn = loop[i % 4] ?? 'up';
    state.links = [{ x: 10, y: 10 }];
    state.heading = turn === 'up' || turn === 'down' ? 'right' : 'up';
    state.voids = [];
    const [dx, dy] = { up: [0, -1], left: [-1, 0], down: [0, 1], right: [1, 0] }[turn] as [number, number];
    state.food = { id: 901, x: 10 + dx, y: 10 + dy };
    events.push(...advance(state, turn));
  }
  return events;
}

const heads = (state: State, count: number, ...turns: Turn[]) => {
  const cells = [];
  for (let i = 0; i < count; i++) {
    advance(state, ...(i === 0 ? turns : []));
    cells.push([state.links[0].x, state.links[0].y]);
  }
  return cells;
};

describe('Transaction Snake speed', () => {
  it('takes 9 ms off every level down to 62 ms', () => {
    expect([1, 2, 5, 9, 10, 11, 40].map(stepMs)).toEqual([145, 136, 109, 73, 64, 62, 62]);
  });

  it('moves one cell per 145 ms on level 1 and faster after levelling up', () => {
    const slow = empty();
    wait(slow, 1.45);
    expect(slow.steps).toBe(10);
    const quick = empty();
    eat(quick, 40);
    quick.voids = [];
    quick.links = [{ x: 0, y: 5 }];
    quick.heading = 'right';
    const { steps } = quick;
    wait(quick, 1.09);
    expect(quick.level).toBe(5);
    expect(quick.steps - steps).toBeGreaterThanOrEqual(9);
  });
});

describe('Transaction Snake turns', () => {
  it('keeps two quick turns and plays them one cell apart', () => {
    const state = empty();
    expect(heads(state, 3, 'up', 'left')).toEqual([
      [8, 9],
      [7, 9],
      [6, 9],
    ]);
  });

  it('ignores a reversal into itself, alone or behind a waiting turn', () => {
    const state = empty();
    expect(heads(state, 2, 'left')).toEqual([
      [9, 10],
      [10, 10],
    ]);
    expect(heads(state, 2, 'up', 'left', 'right')).toEqual([
      [10, 9],
      [11, 9],
    ]);
    expect(state.phase).toBe('play');
  });

  it('lets the opposite key correct a turn that is still waiting', () => {
    expect(heads(empty(), 2, 'up', 'down')).toEqual([
      [8, 11],
      [8, 12],
    ]);
  });

  it('holds at most three turns', () => {
    const state = empty();
    step(state, ['up', 'left', 'up', 'left', 'up']);
    expect(state.turns).toEqual(['up', 'left', 'up']);
  });
});

describe('Transaction Snake payments', () => {
  it('pays 100 times a multiplier that grows every five payments', () => {
    const points = eat(empty(), 11).flatMap((e) => (e.type === 'payment' ? [e.points] : []));
    expect(points).toEqual([100, 100, 100, 100, 200, 200, 200, 200, 200, 300, 300]);
  });

  it('grows by one link and puts out the next payment on a free cell', () => {
    const state = empty();
    state.food = { id: 902, ...inFront(state) };
    advance(state);
    expect(state.links).toHaveLength(4);
    expect(state.links.at(-1)).toEqual({ x: 6, y: 10 });
    const { food } = state;
    if (!food) throw new Error('no payment on the grid');
    expect(food.id).not.toBe(902);
    expect(state.links.some((link) => same(link, food))).toBe(false);
    advance(state);
    expect(state.links).toHaveLength(4);
  });

  it('levels up every ten payments, reports the new level and opens a void away from the head', () => {
    const state = empty();
    const early = eat(state, 9);
    expect(early.some((e) => e.type === 'level')).toBe(false);
    const events = eat(state, 1);
    expect(events).toContainEqual({ type: 'level', level: 2 });
    const [hole] = state.voids;
    if (!hole) throw new Error('no void opened');
    const [head] = state.links;
    expect(Math.abs(hole.x - head.x) + Math.abs(hole.y - head.y)).toBeGreaterThanOrEqual(5);
    expect(hole.heading).toBeNull();
  });

  it('only opens moving voids from level 3, and then not always', () => {
    const kinds = { early: new Set<boolean>(), late: new Set<boolean>() };
    for (let seed = 1; seed < 30; seed++) {
      const state = empty(seed);
      eat(state, 10);
      kinds.early.add(state.voids[0]?.heading !== null);
      eat(state, 10);
      kinds.late.add(state.voids[0]?.heading !== null);
    }
    expect([...kinds.early]).toEqual([false]);
    expect(kinds.late.size).toBe(2);
  });
});

describe('Transaction Snake golden payments', () => {
  it('appears after 15 s for 6 s, and again 9 s after a miss', () => {
    const state = createState(4);
    state.voids = [];
    const seen: [string, number][] = [];
    for (let t = 0; t < 31 * 60; t++) {
      state.links = [{ x: 10, y: 10 }];
      for (const e of step(state, [])) {
        if (e.type === 'golden' || e.type === 'missed') seen.push([e.type, Math.round(t / 60)]);
      }
    }
    expect(seen).toEqual([
      ['golden', 15],
      ['missed', 21],
      ['golden', 30],
    ]);
  });

  it('pays five times as much, counts as a payment, marks its link and waits 15 s for the next', () => {
    const state = empty();
    state.golden = { id: 6, stay: 3, ...inFront(state) };
    const events = advance(state);
    expect(events).toContainEqual({ type: 'payment', points: 500, golden: true, at: { x: 9, y: 10 } });
    expect(state.payments).toBe(1);
    expect(state.gold).toEqual([3]);
    expect(state.links).toHaveLength(4);
    expect(state.golden).toBeNull();
    expect(state.goldenIn).toBeCloseTo(15, 0);
  });
});

describe('Transaction Snake shield', () => {
  it('is offered on every seventh payment, but not while one is out or active', () => {
    const offers = (state: State, count: number) =>
      eat(state, count).filter((e) => e.type === 'offer').length;
    const state = empty();
    expect(offers(state, 6)).toBe(0);
    expect(offers(state, 1)).toBe(1);
    expect(offers(state, 7)).toBe(0);
    state.shieldItem = null;
    state.shield = 5;
    expect(offers(state, 7)).toBe(0);
    state.shield = 0;
    expect(offers(state, 7)).toBe(1);
  });

  it('lasts six seconds and does not make the chain longer', () => {
    const state = empty();
    state.shieldItem = { id: 7, ...inFront(state) };
    expect(advance(state)).toContainEqual({ type: 'shield', at: { x: 9, y: 10 } });
    expect(state.links).toHaveLength(3);
    const events = [];
    let ticks = 0;
    while (state.shield > 0) {
      state.links = [{ x: 10, y: 10 }];
      events.push(...step(state, []));
      ticks++;
    }
    expect(ticks / 60).toBeCloseTo(6, 1);
    expect(events).toContainEqual({ type: 'shieldDown' });
  });

  it('closes a void on contact but does not stop a wall', () => {
    const state = empty();
    state.shield = 6;
    state.voids = [{ id: 8, heading: null, wait: 3, ...inFront(state) }];
    expect(advance(state)).toContainEqual({ type: 'blocked', at: { x: 9, y: 10 } });
    expect(state.voids).toEqual([]);
    expect(state.phase).toBe('play');
    state.links = [{ x: 19, y: 4 }];
    advance(state);
    expect(state.death?.cause).toBe('wall');
  });
});

describe('Transaction Snake voids', () => {
  it('starts with three still ones at least five cells away', () => {
    for (let seed = 0; seed < 20; seed++) {
      const { voids, links } = createState(seed);
      expect(voids).toHaveLength(3);
      for (const v of voids) {
        expect(v.heading).toBeNull();
        expect(Math.abs(v.x - links[0].x) + Math.abs(v.y - links[0].y)).toBeGreaterThanOrEqual(5);
      }
    }
  });

  it('moves one cell every three steps and turns round at walls and pickups', () => {
    const state = empty();
    state.voids = [{ id: 9, x: 1, y: 2, heading: 'left', wait: 3 }];
    state.food = { id: 5, x: 3, y: 2 };
    const path = [];
    for (let i = 0; i < 18; i++) {
      state.links = [{ x: 10, y: 10 }];
      advance(state);
      path.push(state.voids[0]?.x);
    }
    expect(path).toEqual([1, 1, 0, 0, 0, 1, 1, 1, 2, 2, 2, 1, 1, 1, 0, 0, 0, 1]);
  });
});

describe('Transaction Snake deaths', () => {
  it('ends at the wall', () => {
    const state = empty();
    state.links = [{ x: 19, y: 3 }];
    expect(advance(state)).toContainEqual({ type: 'death', cause: 'wall' });
    expect(state.death).toEqual({ cause: 'wall', x: 20, y: 3 });
  });

  it('ends in a void without a shield', () => {
    const state = empty();
    state.voids = [{ id: 8, heading: null, wait: 3, ...inFront(state) }];
    advance(state);
    expect(state.death).toEqual({ cause: 'void', x: 9, y: 10 });
  });

  it('ends on its own chain, but may follow its own tail', () => {
    const square = [
      { x: 5, y: 5 },
      { x: 5, y: 6 },
      { x: 6, y: 6 },
      { x: 6, y: 5 },
    ] as const;
    const chasing = empty();
    chasing.links = [...square];
    chasing.heading = 'right';
    advance(chasing);
    expect(chasing.phase).toBe('play');
    const biting = empty();
    biting.links = [...square, { x: 7, y: 5 }];
    biting.heading = 'right';
    advance(biting);
    expect(biting.death).toEqual({ cause: 'self', x: 6, y: 5 });
  });

  it('reports the crash once, shortly after, and freezes everything else', () => {
    const state = empty();
    state.links = [{ x: 19, y: 3 }];
    advance(state);
    const { steps, score } = state;
    const events = wait(state, 2);
    expect(events).toEqual([{ type: 'crash', cause: 'wall', at: { x: 20, y: 3 } }]);
    expect([state.steps, state.score]).toEqual([steps, score]);
  });
});

describe('Transaction Snake runs', () => {
  it('repeats exactly with the same seed and turns', () => {
    const play = (seed: number) => {
      const state = createState(seed);
      const loop: Turn[] = ['up', 'right', 'down', 'left'];
      for (let t = 0; t < 1200; t++) step(state, t % 45 === 0 ? [loop[(t / 45) % 4] ?? 'up'] : []);
      return state;
    };
    expect(play(11)).toEqual(play(11));
    expect(play(11).food).not.toEqual(play(12).food);
  });
});
