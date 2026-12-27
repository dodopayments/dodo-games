import { describe, expect, it } from 'vitest';
import {
  charge,
  createState,
  elapsedMs,
  nextArrival,
  nextIsVip,
  PAYMENTS,
  type Payment,
  patienceDrain,
  RULES,
  type RushEvent,
  type State,
  spawnEvery,
  step,
  vipChance,
} from './sim.ts';

/** An open shop where nobody new walks in. */
function quiet(...line: Partial<State['queue'][number]>[]): State {
  const state = createState(1);
  state.lastSpawn = Infinity;
  state.queue = line.map((over, i) => ({
    id: 100 + i,
    pays: 'card',
    vip: false,
    patience: 1,
    misses: 0,
    ...over,
  }));
  return state;
}

const wrong = (pays: Payment): Payment => (pays === 'card' ? 'qr' : 'card');

/** Steps to a time on the shop's clock, serving the front customer whenever `serve` says so. */
function runTo(state: State, ms: number, serve: (state: State) => boolean = () => false): RushEvent[] {
  const events: RushEvent[] = [];
  while (elapsedMs(state) < ms) {
    const front = state.queue[0];
    events.push(...step(state, front && serve(state) ? [front.pays] : []));
  }
  return events;
}

const serveAll = (state: State, count: number) => {
  const gains: number[] = [];
  for (let i = 0; i < count; i++) {
    const before = state.score;
    const front = state.queue[0];
    if (!front) throw new Error('Nobody to serve');
    step(state, [front.pays]);
    gains.push(state.score - before);
  }
  return gains;
};

const crowd = (count: number, over: Partial<State['queue'][number]> = {}) =>
  Array.from({ length: count }, (_, i) => ({ pays: PAYMENTS[i % 3] ?? 'card', ...over }));

describe('Checkout Rush scoring', () => {
  it('pays $12, doubled from the 4th in a row and tripled from the 8th', () => {
    const state = quiet(...crowd(9));
    expect(serveAll(state, 9)).toEqual([12, 12, 12, 24, 24, 24, 24, 36, 36]);
    expect(state.served).toBe(9);
    expect(state.bestCombo).toBe(9);
  });

  it('pays three times as much for a VIP, on top of the combo', () => {
    const state = quiet({ vip: true }, {}, {}, { vip: true });
    expect(serveAll(state, 4)).toEqual([36, 12, 12, 72]);
  });

  it('settles the whole queue on every 10th in a row, at $24 each and $72 for a VIP', () => {
    const state = quiet({}, { vip: true }, {}, {});
    state.combo = 9;
    const events = step(state, ['card']);
    expect(events).toContainEqual({ type: 'serve', id: 100, vip: false, points: 36 });
    expect(events).toContainEqual({ type: 'settle', ids: [101, 102, 103], points: 120 });
    expect(state.score).toBe(36 + 120);
    expect(state.served).toBe(4);
    expect(state.queue).toEqual([]);
    expect(state.combo).toBe(10);

    const later = quiet({}, {});
    later.combo = 19;
    expect(step(later, ['card']).map((e) => e.type)).toEqual(['serve', 'settle']);
  });

  it('charges the settlement meter from 0 to 10 and shows it full on the ten', () => {
    expect([0, 1, 9, 10, 11, 20].map(charge)).toEqual([0, 1, 9, 10, 1, 10]);
  });

  it('ignores the UPI key until the rail is unlocked', () => {
    const state = quiet({});
    expect(step(state, ['upi'])).toEqual([]);
    state.upi = true;
    expect(step(state, ['upi'])).toEqual([{ type: 'decline', id: 100 }]);
  });

  it('ignores answers when nobody is waiting', () => {
    const state = quiet();
    state.combo = 5;
    expect(step(state, ['card', 'qr'])).toEqual([]);
    expect(state.combo).toBe(5);
  });
});

describe('Checkout Rush mistakes', () => {
  it('breaks the combo and costs the customer 34% of their patience', () => {
    const state = quiet({ pays: 'crypto' });
    state.combo = 7;
    expect(step(state, ['card'])).toEqual([{ type: 'decline', id: 100 }]);
    expect(state.combo).toBe(0);
    expect(state.lives).toBe(3);
    expect(state.queue[0]?.patience).toBeCloseTo(1 - 0.34 - 1 / 60 / 8, 10);
  });

  it('loses the customer on the third wrong answer, even with patience to spare', () => {
    const state = quiet({ patience: 5 });
    step(state, ['qr', 'qr']);
    expect(state.queue).toHaveLength(1);
    expect(step(state, ['qr']).map((e) => e.type)).toEqual(['decline', 'lose']);
    expect(state.lives).toBe(2);
    expect(state.queue).toHaveLength(0);
    expect(state.leaving[0]?.mood).toBe('lost');
  });

  it('loses the customer early when a wrong answer uses up their patience', () => {
    const state = quiet({ patience: 0.3 });
    expect(step(state, ['qr']).map((e) => e.type)).toEqual(['decline', 'lose']);
  });

  it('closes the shop with the third lost customer and stops counting', () => {
    const state = quiet({ patience: 0.001 }, { patience: 0.001 }, { patience: 0.001 }, {});
    const types = step(state, []).map((e) => e.type);
    expect(types).toEqual(['lose', 'lose', 'lose', 'closed']);
    expect(state.phase).toBe('closed');
    const { score } = state;
    step(state, ['card']);
    expect(state.score).toBe(score);
    expect(state.queue).toEqual([]);
  });
});

describe('Checkout Rush patience', () => {
  const secondsToLeave = (vip: boolean, stage: number) => {
    const state = quiet({ vip });
    state.tick = Math.ceil((stage * RULES.stageMs * 60) / 1000);
    state.stage = stage;
    const from = state.tick;
    while (state.queue.length > 0) step(state, []);
    return (state.tick - from) / 60;
  };

  it('lasts 8 s for a regular and 4.5 s for a VIP at opening time', () => {
    expect(secondsToLeave(false, 0)).toBeCloseTo(8, 1);
    expect(secondsToLeave(true, 0)).toBeCloseTo(4.5, 1);
  });

  it('runs out 16% faster with every stage', () => {
    expect(secondsToLeave(false, 1)).toBeCloseTo(8 / 1.16, 1);
    expect(secondsToLeave(false, 4)).toBeCloseTo(8 / 1.64, 1);
    expect(patienceDrain(true, 4)).toBeCloseTo(1.64 / 4.5, 10);
  });

  it('runs out for the whole queue, not only for the customer in front', () => {
    const state = quiet({}, { patience: 0.001 });
    expect(step(state, [])).toEqual([{ type: 'lose', id: 101 }]);
    expect(state.queue.map((c) => c.id)).toEqual([100]);
  });
});

describe('Checkout Rush opening hours', () => {
  it('lets in the VIPs and payments its odds promise, at every stage', () => {
    const share = (stage: number, upi: boolean) => {
      const state = quiet();
      state.stage = stage;
      state.upi = upi;
      state.tick = Math.ceil((stage * RULES.stageMs * 60) / 1000);
      const seen = { total: 0, vip: 0, upi: 0 };
      for (let i = 0; i < 6000; i++) {
        const { tick } = state;
        state.lastSpawn = -Infinity;
        step(state, []);
        state.tick = tick;
        const [customer] = state.queue.splice(0);
        if (!customer) throw new Error('Nobody came in');
        seen.total++;
        if (customer.vip) seen.vip++;
        if (customer.pays === 'upi') seen.upi++;
      }
      return { vip: seen.vip / seen.total, upi: seen.upi / seen.total };
    };
    expect(share(0, false).vip).toBeCloseTo(0.08, 1);
    expect(share(0, false).upi).toBe(0);
    const late = share(4, true);
    expect(late.vip).toBeGreaterThan(0.18);
    expect(late.vip).toBeLessThan(0.22);
    expect(late.upi).toBeGreaterThan(0.23);
    expect(late.upi).toBeLessThan(0.27);
  });

  it('starts with one regular customer and lets the second in after 1.1 s', () => {
    const state = createState(5);
    expect(state.queue).toHaveLength(1);
    expect(state.queue[0]?.vip).toBe(false);
    while (state.queue.length < 2) step(state, []);
    expect(elapsedMs(state)).toBe(1100);
  });

  it('speeds arrivals up from 1.7 s to 0.78 s and VIP odds from 8% to 20%', () => {
    expect([0, 1, 2, 3, 4].map(spawnEvery)).toEqual([1700, 1470, 1240, 1010, 780]);
    [0.08, 0.11, 0.14, 0.17, 0.2].forEach((odds, stage) => {
      expect(vipChance(stage)).toBeCloseTo(odds, 10);
    });
  });

  it('shows who comes in next as they will be, also when the stage changes on their way in', () => {
    const state = quiet({});
    state.tick = 21.2 * 60;
    state.lastSpawn = 20_600;
    state.next = { pays: 0, vip: 0.095 };
    expect(nextArrival(state)).toBeLessThan(1700);
    expect(nextIsVip(state)).toBe(true);
    const arrival = runTo(state, 23_000).find((e) => e.type === 'arrive');
    expect(arrival).toMatchObject({ vip: true });
  });

  it('changes stage every 22 s, up to the 4th', () => {
    const state = createState(2);
    const seen: [number, number][] = [];
    while (elapsedMs(state) < 130_000) {
      const front = state.queue[0];
      for (const event of step(state, front ? [front.pays] : [])) {
        if (event.type === 'stage') seen.push([event.stage, Math.round(elapsedMs(state) / 1000)]);
      }
    }
    expect(seen).toEqual([
      [1, 22],
      [2, 44],
      [3, 66],
      [4, 88],
    ]);
  });

  it('keeps the measured arrival rate of each stage while the queue has room', () => {
    const state = createState(11);
    const arrivals: number[] = [];
    while (elapsedMs(state) < 110_000) {
      const front = state.queue[0];
      const events = step(state, front ? [front.pays] : []);
      if (events.some((e) => e.type === 'arrive')) arrivals.push(elapsedMs(state));
    }
    const gapsBetween = (from: number, to: number) =>
      arrivals.flatMap((at, i) => {
        const before = arrivals[i - 1];
        return before !== undefined && before >= from && at < to ? [at - before] : [];
      });
    for (const gap of gapsBetween(0, 22_000)) expect(gap).toBeCloseTo(1700, -2);
    for (const gap of gapsBetween(88_000, 110_000)) expect(gap).toBeCloseTo(783, -1);
  });

  it('never lets more than five queue, and fills a free place at once', () => {
    const state = createState(3);
    state.queue = [];
    while (state.queue.length < 5) {
      step(state, []);
      for (const customer of state.queue) customer.patience = 1;
    }
    for (let i = 0; i < 200; i++) {
      for (const customer of state.queue) customer.patience = 1;
      step(state, []);
      expect(state.queue).toHaveLength(5);
    }
    const front = state.queue[0]?.pays ?? 'card';
    expect(step(state, [front]).map((e) => e.type)).toContain('arrive');
    expect(state.queue).toHaveLength(5);
  });

  it('warns every 0.9 s while four or more are waiting', () => {
    const state = quiet({}, {}, {}, {});
    state.tick = 600;
    const count = (ms: number) =>
      runTo(state, elapsedMs(state) + ms).filter((e) => e.type === 'crowded').length;
    expect(count(2800)).toBe(4);
    state.queue.pop();
    expect(count(2000)).toBe(0);
  });

  it('unlocks UPI at 30 s and only then sends UPI customers', () => {
    const state = createState(8);
    const payments = new Set<Payment>();
    const before = runTo(state, 29_980, (s) => {
      for (const customer of s.queue) payments.add(customer.pays);
      return true;
    });
    expect(before.some((e) => e.type === 'upi')).toBe(false);
    expect([...payments].sort()).toEqual(['card', 'crypto', 'qr']);
    const after = runTo(state, 60_000, (s) => {
      for (const customer of s.queue) payments.add(customer.pays);
      return true;
    });
    expect(after.filter((e) => e.type === 'upi')).toHaveLength(1);
    expect(payments.has('upi')).toBe(true);
  });
});

describe('Checkout Rush runs', () => {
  it('ends an unattended shop when three customers have walked out', () => {
    const state = createState(4);
    while (state.phase === 'open') step(state, []);
    expect(state.lives).toBe(0);
    expect(state.score).toBe(0);
    expect(elapsedMs(state) / 1000).toBeGreaterThan(8);
    expect(elapsedMs(state) / 1000).toBeLessThan(13);
  });

  it('gives the same shift for the same seed and answers', () => {
    const play = (seed: number) => {
      const state = createState(seed);
      for (let i = 0; i < 4000; i++) {
        const front = state.queue[0];
        const press = front && i % 37 === 0 ? [i % 5 === 0 ? wrong(front.pays) : front.pays] : [];
        step(state, press);
      }
      return state;
    };
    expect(play(21)).toEqual(play(21));
    expect(play(21)).not.toEqual(play(22));
  });
});
