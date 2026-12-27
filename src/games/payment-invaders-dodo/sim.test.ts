import { describe, expect, it } from 'vitest';
import { autoplay } from './autoplay.ts';
import {
  type Controls,
  createState,
  ENEMIES,
  type Enemy,
  type EnemyKind,
  FIELD,
  type InvaderEvent,
  type PickupKind,
  RULES,
  SHIP,
  type State,
  step,
} from './sim.ts';

const idle: Controls = { move: 0, target: null, fire: false, spread: false, shield: false };
const fire: Controls = { ...idle, fire: true };
const spread: Controls = { ...idle, spread: true };

function run(state: State, steps: number, input: Controls = idle): InvaderEvent[] {
  const events: InvaderEvent[] = [];
  for (let i = 0; i < steps; i++) events.push(...step(state, input));
  return events;
}

const count = (events: InvaderEvent[], type: InvaderEvent['type']) =>
  events.filter((e) => e.type === type).length;

/** One invader of the wanted kind, standing still in front of the ship, that never fires on its own. */
function duel(kind: EnemyKind, over: Partial<Enemy> = {}, seed = 1): { state: State; enemy: Enemy } {
  const state = createState(seed);
  const enemy: Enemy = {
    id: 900,
    kind,
    x: (FIELD.w - ENEMIES[kind].w) / 2,
    y: 300,
    health: ENEMIES[kind].health,
    guarded: kind === 'shielded',
    guardLeft: RULES.guardUp,
    charges: [],
    ...over,
  };
  state.enemies = [enemy];
  state.march.speed = 0;
  return { state, enemy };
}

/** A wave as it stands when it starts. */
function wave(n: number, seed = 1): Enemy[] {
  const { state } = duel('chargeback', { health: 1 }, seed);
  state.wave = n - 1;
  while (state.wave < n) step(state, fire);
  return state.enemies;
}

const kinds = (enemies: Enemy[]) => {
  const tally: Partial<Record<EnemyKind, number>> = {};
  for (const e of enemies) tally[e.kind] = (tally[e.kind] ?? 0) + 1;
  return tally;
};

const shot = (state: State, over: Partial<State['shots'][number]> = {}) =>
  state.shots.push({ id: 700, x: state.ship.x + 26, y: SHIP.y - 20, vx: 0, vy: 5, ...over });

describe('Payment Invaders ship', () => {
  it('moves 6 px a step by key and by pointer, and stops at the sides', () => {
    const state = createState(1);
    const start = state.ship.x;
    run(state, 10, { ...idle, move: -1 });
    expect(state.ship.x).toBe(start - 60);
    run(state, 5, { ...idle, target: start });
    expect(state.ship.x).toBe(start - 30);
    run(state, 20, { ...idle, target: start });
    expect(state.ship.x).toBe(start);
    run(state, 100, { ...idle, move: 1, target: 0 });
    expect(state.ship.x).toBe(FIELD.w - SHIP.w);
  });

  it('fires one laser every 12 steps while the key is held', () => {
    expect(count(run(createState(1), 48, fire), 'fire')).toBe(4);
  });

  it('spends 25 energy on five bolts, half a second apart, until it runs dry', () => {
    const state = createState(1);
    state.enemies = state.enemies.slice(0, 1);
    step(state, spread);
    expect(state.bolts.map((b) => Math.round(b.vx * 10) / 10)).toEqual([-4, -2.1, 0, 2.1, 4]);
    expect(state.spreadEnergy).toBeCloseTo(75.1);
    // Four charges, plus the 0.1 a step that comes back meanwhile.
    expect(count(run(state, 149, spread), 'spread')).toBe(3);
    expect(state.spreadEnergy).toBeLessThan(RULES.spreadCost);
  });

  it('puts a shield up for three seconds that takes shots for the ship', () => {
    const { state } = duel('chargeback', { x: 20 });
    step(state, { ...idle, shield: true });
    expect(state.shieldEnergy).toBeCloseTo(70.05);
    shot(state);
    const events = run(state, 20, { ...idle, shield: true });
    expect(count(events, 'absorb')).toBe(1);
    expect(state.lives).toBe(3);
    expect(count(events, 'shield')).toBe(0);
    run(state, 159);
    expect(state.shieldLeft).toBe(0);
    shot(state);
    run(state, 20);
    expect(state.lives).toBe(2);
  });

  it('loses one life to a volley, then is safe for two seconds', () => {
    const { state } = duel('chargeback', { x: 20 });
    state.combo = 3;
    state.comboLeft = 500;
    shot(state);
    shot(state, { x: state.ship.x + 2 });
    expect(count(run(state, 20), 'hurt')).toBe(1);
    expect(state.combo).toBe(1);
    run(state, 90);
    shot(state);
    run(state, 8);
    expect(state.lives).toBe(2);
    run(state, 60);
    shot(state);
    run(state, 20);
    expect(state.lives).toBe(1);
  });
});

describe('Payment Invaders enemies', () => {
  it.each([
    ['chargeback', 1, 100],
    ['bug', 1, 150],
    ['fraudster', 2, 250],
    ['boss', 38, 5000],
  ] as const)('needs the original number of hits and pays the original points: %s', (kind, hits, points) => {
    const { state, enemy } = duel(kind);
    const events: InvaderEvent[] = [];
    while (state.score === 0 && state.tick < 2000) {
      state.ship.safe = 2;
      events.push(...step(state, fire));
    }
    expect(enemy.health).toBe(0);
    expect(count(events, 'graze') + count(events, 'kill')).toBe(hits);
    expect(state.score).toBe(points);
  });

  it('stops frontal lasers with a raised front shield, but not the slanted bolts of a spread', () => {
    const front = duel('shielded');
    expect(count(run(front.state, 60, fire), 'guard')).toBeGreaterThan(2);
    expect(front.enemy.health).toBe(3);
    // Standing so that the second bolt from the side meets it.
    const side = duel('shielded');
    side.state.ship.x = side.enemy.x + ENEMIES.shielded.w / 2 - SHIP.w / 2 - 0.21 * 200;
    step(side.state, spread);
    run(side.state, 40);
    expect(side.enemy.health).toBe(2);
  });

  it('drops the front shield for 80 steps after 240', () => {
    const { state, enemy } = duel('shielded', { x: 20 });
    run(state, 239);
    expect(enemy.guarded).toBe(true);
    step(state, idle);
    expect(enemy.guarded).toBe(false);
    run(state, 79);
    expect(enemy.guarded).toBe(false);
    step(state, idle);
    expect(enemy.guarded).toBe(true);
  });

  it('fires at the original rates', () => {
    const rate = (kind: EnemyKind) => {
      const { state } = duel(kind, { x: 20, y: 0 });
      const steps = 40_000;
      let shots = 0;
      for (let i = 0; i < steps; i++) {
        state.ship.safe = 2;
        shots += count(step(state, idle), 'shoot');
      }
      return shots / steps;
    };
    expect(rate('chargeback')).toBeCloseTo(0.002, 3);
    expect(rate('fraudster')).toBeCloseTo(0.004, 3);
    expect(rate('boss') * 10).toBeCloseTo(0.14, 1);
  });

  it('announces every boss volley half a second ahead', () => {
    const { state } = duel('boss', { x: 20, y: 0 });
    const announced: number[] = [];
    const fired: number[] = [];
    for (let i = 0; i < 3000; i++) {
      state.ship.safe = 2;
      for (const e of step(state, idle)) {
        if (e.type === 'charge') announced.push(i);
        if (e.type === 'shoot') fired.push(i);
      }
    }
    expect(fired.length).toBeGreaterThan(20);
    expect(announced.slice(0, fired.length).map((i) => i + RULES.bossTell)).toEqual(fired);
  });

  it('fires three shots at a time from a boss', () => {
    const { state } = duel('boss', { charges: [1] });
    step(state, idle);
    expect(state.shots.map((s) => [s.vx, s.vy])).toEqual([
      [-0.8, 4],
      [0, 4],
      [0.8, 4],
    ]);
  });

  it('marches as one, and turns and drops 15 px at a side', () => {
    const state = createState(3);
    const [first] = state.enemies;
    const last = state.enemies.findLast((e) => e.y === 50);
    if (!first || !last) throw new Error('empty wave');
    let steps = 0;
    while (count(step(state, idle), 'drop') === 0) steps++;
    expect(last.x + ENEMIES[last.kind].w).toBeGreaterThanOrEqual(FIELD.w);
    expect(steps).toBe(FIELD.w - 80 - 5 * 65 - ENEMIES[last.kind].w - 1);
    expect(first.y).toBe(65);
    const { x } = first;
    step(state, idle);
    expect(first.x).toBe(x - 1);
  });

  it('ends the run when an invader reaches the line of the ship', () => {
    const { state } = duel('bug', { x: 20, y: SHIP.y - ENEMIES.bug.h - 1 });
    run(state, 5);
    expect(state.phase).toBe('play');
    state.enemies[0] = { ...(state.enemies[0] as Enemy), y: SHIP.y - ENEMIES.bug.h };
    expect(count(run(state, 5), 'breach')).toBe(1);
    expect(state.phase).toBe('over');
  });

  it('ends the run once when the last life goes on the step an invader reaches the line', () => {
    const { state } = duel('bug', { y: SHIP.y - ENEMIES.bug.h });
    state.lives = 1;
    shot(state, { y: SHIP.y });
    const events = run(state, 5);
    expect(count(events, 'hurt') + count(events, 'breach')).toBe(1);
    expect(state.phase).toBe('over');
  });
});

describe('Payment Invaders waves', () => {
  it('grows and speeds up on the original curve', () => {
    const size = (n: number) => wave(n).length;
    expect([1, 2, 3, 6, 9, 12].map((n) => (n === 1 ? createState(1).enemies.length : size(n)))).toEqual([
      18,
      3 * 7,
      4 * 7,
      5 * 9,
      6 * 10,
      6 * 10,
    ]);
    const { state } = duel('chargeback');
    expect(createState(1).march.speed).toBe(1);
    run(state, 60, fire);
    expect(state.wave).toBe(2);
    expect(state.march.speed).toBeCloseTo(1.2);
  });

  it('puts fraudsters in front, shields every other one from wave 3, and mixes bugs into the second rank', () => {
    const two = wave(2);
    expect(kinds(two.slice(0, 7))).toEqual({ fraudster: 7 });
    expect(kinds(wave(3).slice(0, 7))).toEqual({ shielded: 4, fraudster: 3 });
    const second = Array.from({ length: 30 }, (_, seed) => wave(2, seed).slice(7, 14)).flat();
    const tally = kinds(second);
    expect((tally.bug ?? 0) / second.length).toBeCloseTo(0.5, 0);
    expect((tally.bug ?? 0) + (tally.chargeback ?? 0)).toBe(second.length);
    expect(kinds(two.slice(14))).toEqual({ chargeback: 7 });
  });

  it('sends a boss every fifth wave, with up to three fraudsters', () => {
    expect(kinds(wave(5))).toEqual({ boss: 1, fraudster: 1 });
    expect(kinds(wave(10))).toEqual({ boss: 1, fraudster: 2 });
    expect(kinds(wave(20))).toEqual({ boss: 1, fraudster: 3 });
  });
});

describe('Payment Invaders scoring and power-ups', () => {
  const killAt = (combo: number, kind: EnemyKind = 'bug') => {
    const { state } = duel(kind);
    state.combo = combo;
    state.comboLeft = 500;
    while (state.score === 0) step(state, fire);
    return state;
  };

  it('multiplies points by the combo, rounded down, and adds .1 up to 5', () => {
    expect(killAt(1.3).score).toBe(195);
    expect(killAt(1.3).combo).toBeCloseTo(1.4);
    expect(killAt(5).score).toBe(750);
    expect(killAt(5).combo).toBe(5);
  });

  it('holds the combo for two seconds, then lets it run out', () => {
    const { state } = duel('chargeback', { x: 20 });
    state.combo = 1.5;
    state.comboLeft = RULES.comboHold;
    run(state, 120);
    expect(state.combo).toBe(1.5);
    run(state, 20);
    expect(state.combo).toBeCloseTo(1.3);
    run(state, 100);
    expect(state.combo).toBe(1);
  });

  it('gives each power-up its effect, up to the limits', () => {
    const take = (kind: PickupKind, over: Partial<State> = {}) => {
      const { state } = duel('chargeback', { x: 20 });
      Object.assign(state, { shieldEnergy: 10, spreadEnergy: 10, comboLeft: 500, ...over });
      state.ship.boltIn = 12;
      state.pickups = [{ id: 1, kind, x: state.ship.x, y: SHIP.y - 40 }];
      const events = run(state, 10);
      expect(events).toContainEqual({ type: 'pickup', kind });
      return state;
    };
    expect(take('ssl').shieldEnergy).toBeCloseTo(60.5, 0);
    expect(take('ssl', { shieldEnergy: 80 }).shieldEnergy).toBe(100);
    expect(take('encryption').spreadEnergy).toBeCloseTo(51, 0);
    expect(take('encryption').ship.boltIn).toBe(0);
    expect(take('compliance', { combo: 2 }).combo).toBe(3);
    expect(take('compliance', { combo: 4.5 }).combo).toBe(5);
    expect(take('life').lives).toBe(4);
    expect(take('life', { lives: 5 }).lives).toBe(5);
  });

  it('drops a power-up from one kill in ten, and always from a boss', () => {
    const drops = (kind: EnemyKind, seeds: number) => {
      let dropped = 0;
      for (let seed = 0; seed < seeds; seed++) {
        const { state } = duel(kind, { health: 1 }, seed);
        while (state.score === 0) step(state, fire);
        dropped += state.pickups.length;
      }
      return dropped / seeds;
    };
    expect(drops('boss', 20)).toBe(1);
    expect(Math.abs(drops('bug', 800) - 0.1)).toBeLessThan(0.035);
  });

  it('counts shielded fraudsters as fraudsters and unlocks each achievement once', () => {
    const { state } = duel('shielded', { guarded: false, health: 1 });
    state.kills.fraudsters = 9;
    state.score = 9_900;
    const first: InvaderEvent[] = [];
    while (state.enemies.length === 1) first.push(...step(state, fire));
    expect(state.kills.fraudsters).toBe(10);
    expect(first.flatMap((e) => (e.type === 'achievement' ? [e.id] : []))).toEqual([
      'firstBlood',
      'fraudHunter',
      'score10k',
    ]);
    const later: InvaderEvent[] = [];
    while (state.wave < 3) later.push(...step(state, autoplay(state)));
    expect(later.some((e) => e.type === 'achievement' && first.some((f) => 'id' in f && f.id === e.id))).toBe(
      false,
    );
  });
});

describe('Payment Invaders runs', () => {
  it('gives the same run for the same seed and input, and another for another seed', () => {
    const play = (seed: number) => {
      const state = createState(seed);
      for (let i = 0; i < 1500; i++) step(state, autoplay(state));
      return state;
    };
    expect(play(42)).toEqual(play(42));
    expect(play(42).shots).not.toEqual(play(43).shots);
  });

  it('can be played past two bosses', () => {
    const state = createState(7);
    while (state.phase === 'play' && state.wave < 11) step(state, autoplay(state));
    expect(state.kills.bosses).toBe(2);
  });
});
