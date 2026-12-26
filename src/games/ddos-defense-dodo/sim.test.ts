import { describe, expect, it } from 'vitest';
import { fieldFor } from '../../engine/field.ts';
import { STEP } from '../../engine/loop.ts';
import { autoplay } from './autoplay.ts';
import {
  BOTS,
  type Bot,
  type BotKind,
  type Command,
  createState,
  type DefenseEvent,
  FIELD_H,
  type State,
  step,
} from './sim.ts';
import { byUrgency, neighbour } from './targeting.ts';

const DESKTOP = fieldFor({ width: 1280, height: 800 }, FIELD_H);
const PHONE = fieldFor({ width: 390, height: 844 }, FIELD_H);

function run(state: State, seconds: number, act: (state: State) => Command[] = () => []): DefenseEvent[] {
  const events: DefenseEvent[] = [];
  for (let i = 0; i < Math.round(seconds / STEP); i++) events.push(...step(state, act(state)));
  return events;
}

/** A wave under way with nothing in it, which never ends because its last bot is far off. */
function quiet(field = DESKTOP): State {
  const state = createState(1, field);
  state.introLeft = 0;
  state.queue = ['basic'];
  state.spawnIn = Infinity;
  return state;
}

function add(state: State, kind: BotKind, x: number, y: number): Bot {
  const bot = { id: state.nextId++, kind, x, y, hp: BOTS[kind].hp, weave: 0 };
  state.bots.push(bot);
  return bot;
}

const pop = (bot: Bot): Command[] => [{ type: 'pop', id: bot.id }];

/** Pops `count` fresh plain bots one step apart. */
function chain(state: State, count: number): DefenseEvent[] {
  return Array.from({ length: count }, () => step(state, pop(add(state, 'basic', 400, 0)))).flat();
}

function shop(credits: number, over: Partial<State> = {}): State {
  return Object.assign(createState(1, DESKTOP), { phase: 'shop', credits, queue: [] }, over);
}

/** Seconds a bot needs from a point to the core. */
function walk(kind: BotKind, x: number, y: number, field = DESKTOP, limiter = 0): number {
  const state = quiet(field);
  state.levels.limiter = limiter;
  add(state, kind, x, y);
  let seconds = 0;
  while (state.bots.length > 0 && seconds < 120) {
    step(state, []);
    seconds += STEP;
  }
  return seconds;
}

/** Every bot kind of one wave, in the order it is queued. */
function lineup(wave: number, seed = 3): BotKind[] {
  const state = shop(0, { wave: wave - 1 });
  state.rng.a = seed;
  step(state, [{ type: 'next' }]);
  return state.queue;
}

const count = (kinds: BotKind[], kind: BotKind) => kinds.filter((k) => k === kind).length;

describe('scoring', () => {
  it('pays credit times the multiplier and raises it every fifth pop in a row', () => {
    const state = quiet();
    const events = chain(state, 11);
    const gains = events.flatMap((e) => (e.type === 'pop' ? [e.gain] : []));
    // The fifth pop is still paid at the old rate, as in the original.
    expect(gains).toEqual([10, 10, 10, 10, 10, 20, 20, 20, 20, 20, 30]);
    expect(events.filter((e) => e.type === 'combo')).toHaveLength(2);
    expect(state.score).toBe(11);
    expect(state.credits).toBe(300 + 50 + 100 + 30);
  });

  it('caps the multiplier at 8', () => {
    const state = quiet();
    chain(state, 60);
    expect(state.multiplier).toBe(8);
  });

  it('drops the streak after 2.6 s without a pop, but not in the shop', () => {
    const state = quiet();
    chain(state, 5);
    run(state, 2.5);
    expect(state.multiplier).toBe(2);
    run(state, 0.2);
    expect(state.multiplier).toBe(1);

    const browsing = shop(0, { streak: 7, streakLeft: 1, multiplier: 2 });
    run(browsing, 10);
    expect(browsing.multiplier).toBe(2);
  });

  it('pays turret and honeypot kills without the multiplier', () => {
    const state = quiet();
    state.levels.firewall = 1;
    Object.assign(state, { multiplier: 5, streak: 20, streakLeft: 60 });
    add(state, 'fast', 150, 0);
    const events = run(state, 1.5);
    expect(events).toContainEqual(expect.objectContaining({ type: 'pop', by: 'firewall', gain: 15 }));
    expect(state.streak).toBe(20);
  });
});

describe('waves', () => {
  it('grows by the original table', () => {
    expect(lineup(2).sort()).toEqual([...Array(6).fill('basic'), 'fast', ...Array(5).fill('swarm')]);
    const nine = lineup(9);
    expect(['basic', 'fast', 'tank', 'swarm'].map((kind) => count(nine, kind as BotKind))).toEqual([
      13, 4, 3, 12,
    ]);
    const first = createState(1, DESKTOP);
    expect(first.queue).toEqual(Array(5).fill('basic'));
  });

  it('opens every fifth wave with a boss and light escorts', () => {
    for (const [wave, escorts] of [
      [5, 5],
      [10, 7],
    ] as const) {
      const [first, ...rest] = lineup(wave);
      expect(first).toBe('boss');
      expect(rest).toHaveLength(escorts);
      expect(rest.every((kind) => kind === 'swarm' || kind === 'fast')).toBe(true);
    }
  });

  it('sends bots faster each wave down to one every .35 s', () => {
    const gap = (wave: number) => {
      const state = shop(0, { wave: wave - 1 });
      step(state, [{ type: 'next' }]);
      const arrivals: number[] = [];
      let known = 0;
      while (arrivals.length < 3) {
        step(state, []);
        if (state.nextId > known && state.bots.length > known) {
          known = state.bots.length;
          arrivals.push(state.tick);
        }
      }
      return ((arrivals[2] ?? 0) - (arrivals[1] ?? 0)) * STEP;
    };
    expect(gap(2)).toBeCloseTo(1.05, 1);
    expect(gap(9)).toBeCloseTo(0.7, 1);
    expect(gap(22)).toBeCloseTo(0.35, 1);
  });

  it('pays 60 + 40 per wave and opens the shop once the field is clear', () => {
    const state = quiet();
    state.wave = 3;
    state.queue = [];
    const last = add(state, 'basic', 300, 0);
    const events = step(state, pop(last));
    expect(events).toContainEqual({ type: 'clear', wave: 3, bonus: 180 });
    expect(state.phase).toBe('shop');
    expect(state.credits).toBe(300 + 10 + 180);
    const before = structuredClone(state);
    run(state, 5);
    expect({ ...state, tick: 0 }).toEqual({ ...before, tick: 0 });
  });
});

describe('bots', () => {
  it('splits a boss into 5 + wave/5 light bots around it', () => {
    const state = quiet();
    state.wave = 10;
    const boss = add(state, 'boss', 400, 0);
    boss.hp = 1;
    const events = step(state, pop(boss));
    expect(events.find((e) => e.type === 'split')).toMatchObject({ children: expect.any(Array) });
    expect(state.bots).toHaveLength(7);
    for (const bot of state.bots) {
      expect(['swarm', 'fast']).toContain(bot.kind);
      expect(Math.hypot(bot.x - 400, bot.y)).toBeLessThan(45);
    }
  });

  it('takes 3 taps for a botnet and 20 for a boss', () => {
    for (const [kind, taps] of [
      ['tank', 3],
      ['boss', 20],
    ] as const) {
      const state = quiet();
      const bot = add(state, kind, 500, 0);
      let used = 0;
      while (state.score === 0) {
        step(state, pop(bot));
        used++;
      }
      expect(used).toBe(taps);
    }
  });

  it('costs the original health per kind, without scoring', () => {
    for (const [kind, damage] of [
      ['basic', 8],
      ['fast', 6],
      ['tank', 16],
      ['swarm', 4],
      ['boss', 26],
    ] as const) {
      const state = quiet();
      Object.assign(state, { streak: 12, streakLeft: 60, multiplier: 3 });
      add(state, kind, 60, 0);
      run(state, 3);
      expect(state.health, kind).toBe(100 - damage);
      expect([state.score, state.streak, state.multiplier]).toEqual([0, 0, 1]);
    }
  });

  it('ends the run at zero health and then stands still', () => {
    const state = quiet();
    state.health = 8;
    add(state, 'basic', 60, 0);
    expect(run(state, 2).filter((e) => e.type === 'down')).toHaveLength(1);
    expect(state).toMatchObject({ phase: 'down', health: 0 });
    const last = add(state, 'basic', 60, 0);
    run(state, 2, () => pop(last));
    expect(state.score).toBe(0);
  });
});

describe('upgrades', () => {
  const buy = (state: State, what: 'firewall' | 'limiter' | 'honeypot' | 'shield' | 'heal') =>
    step(state, [{ type: 'buy', what }]);

  it('charges the original prices and stops at the last level', () => {
    const paid = (what: 'firewall' | 'limiter' | 'honeypot' | 'shield') => {
      const state = shop(100_000);
      const prices: number[] = [];
      for (let i = 0; i < 7; i++) {
        const before = state.credits;
        buy(state, what);
        if (state.credits < before) prices.push(before - state.credits);
      }
      return prices;
    };
    expect(paid('firewall')).toEqual([500, 775, 1201, 1861, 2884]);
    expect(paid('limiter')).toEqual([600, 900, 1350, 2025, 3037]);
    expect(paid('honeypot')).toEqual([700, 1190, 2023]);
    expect(paid('shield')).toEqual([650, 975, 1462, 2193]);
  });

  it('sells nothing the player cannot afford, or during a wave', () => {
    const poor = shop(499);
    buy(poor, 'firewall');
    expect(poor).toMatchObject({ credits: 499, levels: { firewall: 0 } });
    const busy = quiet();
    busy.credits = 5000;
    buy(busy, 'firewall');
    expect(busy.levels.firewall).toBe(0);
  });

  it('repairs 30 health for 300, up to 100, and only when hurt', () => {
    const state = shop(1000, { health: 85 });
    buy(state, 'heal');
    expect(state).toMatchObject({ health: 100, credits: 700 });
    buy(state, 'heal');
    expect(state.credits).toBe(700);
  });

  it('slows bots by 13 % per limiter level', () => {
    const plain = walk('basic', 400, 0);
    expect(plain).toBeCloseTo((400 - 52.8) / 34, 1);
    expect(plain / walk('basic', 400, 0, DESKTOP, 5)).toBeCloseTo(0.35, 2);
  });

  it('lets the turret reach further and shoot faster with each level', () => {
    const kills = (level: number, distance: number) => {
      const state = quiet();
      state.levels.firewall = level;
      const bot = add(state, 'boss', distance, 0);
      run(state, 3.3, () => {
        bot.x = distance;
        return [];
      });
      return 20 - bot.hp;
    };
    expect(kills(1, 185)).toBeGreaterThan(1);
    expect(kills(1, 195)).toBe(0);
    expect(kills(5, 340)).toBeGreaterThan(kills(1, 185) * 2);
  });

  it('traps bots that come near the honeypot, at multiplier 1', () => {
    const state = quiet();
    state.levels.honeypot = 1;
    Object.assign(state, { streak: 20, streakLeft: 60, multiplier: 5 });
    // 0.22 of 1280 and 0.16 of 800 from the core; level 1 pulls from 145 px.
    add(state, 'tank', 281.6 + 100, 128);
    const far = add(state, 'basic', 281.6 + 200, 500);
    const events = run(state, 4);
    expect(events).toContainEqual(expect.objectContaining({ type: 'pop', by: 'honeypot', gain: 34 }));
    expect(state.bots).toEqual([far]);
    expect(state.health).toBe(100);
  });

  it('absorbs three hits per shield level and regains one each wave', () => {
    const state = shop(5000);
    buy(state, 'shield');
    expect(state.shield).toBe(3);
    step(state, [{ type: 'next' }]);
    state.queue = ['basic'];
    state.introLeft = Infinity;
    for (let i = 0; i < 4; i++) add(state, 'boss', 60, 0);
    const events = step(state, []);
    expect(events.filter((e) => e.type === 'absorb')).toHaveLength(3);
    expect(state).toMatchObject({ shield: 0, health: 74 });
    Object.assign(state, { phase: 'shop', bots: [] });
    step(state, [{ type: 'next' }]);
    expect(state.shield).toBe(1);
  });
});

describe('difficulty follows the window as it did in the original', () => {
  const original = (window: { w: number; h: number }, side: 'side' | 'top') =>
    ((side === 'side' ? window.w : window.h) / 2 + 30 - 52.8) / 34;

  it('is the same at 1280x800', () => {
    expect(DESKTOP).toEqual({ w: 1280, h: 800 });
    expect(walk('basic', 670, 0)).toBeCloseTo(original({ w: 1280, h: 800 }, 'side'), 1);
    expect(walk('basic', 0, -430)).toBeCloseTo(original({ w: 1280, h: 800 }, 'top'), 1);
  });

  it('is within 6 % at 390x844', () => {
    const phone = { w: 390, h: 844 };
    for (const [seconds, side] of [
      [walk('basic', PHONE.w / 2 + 30, 0, PHONE), 'side'],
      [walk('basic', 0, PHONE.h / 2 + 30, PHONE), 'top'],
    ] as const) {
      const ratio = seconds / original(phone, side);
      expect(ratio).toBeGreaterThan(0.94);
      expect(ratio).toBeLessThanOrEqual(1);
    }
  });

  it('gives a phone much less time to react, from bots that start on the rim', () => {
    const firstDistances = (field: typeof DESKTOP) => {
      let total = 0;
      for (let seed = 1; seed <= 200; seed++) {
        const state = createState(seed, field);
        while (state.bots.length === 0) step(state, []);
        const [bot] = state.bots;
        if (!bot) continue;
        const outside = Math.max(Math.abs(bot.x) - field.w / 2, Math.abs(bot.y) - field.h / 2);
        expect(outside).toBeGreaterThan(28);
        total += Math.hypot(bot.x, bot.y);
      }
      return total / 200;
    };
    // Average distance to the original's rim: half from the sides, half from top and bottom.
    const rim = (w: number, h: number) => {
      let total = 0;
      for (let t = -0.4995; t < 0.5; t += 0.001) {
        total += Math.hypot(w / 2 + 30, t * h) + Math.hypot(t * w, h / 2 + 30);
      }
      return total / 2000;
    };
    expect(firstDistances(DESKTOP) / rim(1280, 800)).toBeCloseTo(1, 1);
    expect(firstDistances(PHONE) / rim(390, 844)).toBeCloseTo(0.95, 1);
  });

  it('can be played past the first boss on a desktop and on a phone', () => {
    for (const field of [DESKTOP, PHONE]) {
      const waves = [1, 2, 3, 4].map((seed) => {
        const state = createState(seed, field);
        run(state, 400, autoplay);
        return state.wave;
      });
      expect(Math.min(...waves)).toBeGreaterThan(5);
    }
  });

  it('is lost in the second or third wave by a player who does nothing', () => {
    const state = createState(5, DESKTOP);
    run(state, 200, ({ phase }) => (phase === 'shop' ? [{ type: 'next' }] : []));
    expect(state.phase).toBe('down');
    expect(state.wave).toBeLessThanOrEqual(3);
  });
});

describe('keyboard targeting', () => {
  it('puts the bot that arrives first on top, not the closest one', () => {
    const state = quiet();
    const slow = add(state, 'tank', 200, 0);
    const quick = add(state, 'fast', 0, 260);
    expect(byUrgency(state)).toEqual([quick, slow]);
  });

  it('ignores bots on their way into the honeypot until last', () => {
    const state = quiet();
    state.levels.honeypot = 1;
    const caught = add(state, 'fast', 240, 128);
    const free = add(state, 'basic', -500, 0);
    expect(byUrgency(state)).toEqual([free, caught]);
  });

  it('moves to a bot in the direction of the arrow, or stays', () => {
    const state = quiet();
    const middle = add(state, 'basic', 0, 200);
    const right = add(state, 'basic', 150, 220);
    add(state, 'basic', 500, 200);
    expect(neighbour(state, middle, 1, 0)).toBe(right);
    expect(neighbour(state, middle, -1, 0)).toBeNull();
  });
});

describe('determinism', () => {
  it('gives the same run for the same seed and input', () => {
    const play = () => {
      const state = createState(42, DESKTOP);
      run(state, 90, autoplay);
      return state;
    };
    expect(play()).toEqual(play());
  });

  it('gives a different run for another seed', () => {
    const start = (seed: number) => {
      const state = createState(seed, DESKTOP);
      run(state, 6);
      return state.bots.map(({ x, y }) => [x, y]);
    };
    expect(start(1)).not.toEqual(start(2));
  });
});
