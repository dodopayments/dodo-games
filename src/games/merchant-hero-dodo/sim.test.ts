import { describe, expect, it } from 'vitest';
import { fieldFor } from '../../engine/field.ts';
import { STEP } from '../../engine/loop.ts';
import { autoplay, IDLE } from './autoplay.ts';
import {
  type Controls,
  createState,
  ENEMIES,
  type Enemy,
  type EnemyKind,
  FIELD_H,
  type HeroEvent,
  type Levels,
  RULES,
  type State,
  step,
  waveName,
} from './sim.ts';

const WIDE = fieldFor({ width: 1280, height: 800 }, FIELD_H);
const PHONE = fieldFor({ width: 390, height: 844 }, FIELD_H);
const KINDS: EnemyKind[] = ['comet', 'phantom', 'drone'];

/** Starts wave `n` the way a player does: by picking an upgrade after the wave before it. */
function atWave(n: number, field = WIDE, seed = 1): State {
  const state = createState(seed, field);
  if (n === 1) return state;
  Object.assign(state, { phase: 'upgrade', wave: n - 1, spawnLeft: 0 });
  step(state, { ...IDLE, pick: 'spread' });
  state.levels.spread = 0;
  return state;
}

/** A wave that sends nobody and never ends. */
function quiet(field = WIDE): State {
  const state = createState(1, field);
  state.spawnIn = Infinity;
  return state;
}

/** Puts an enemy that keeps still into the field. */
function enemy(state: State, kind: EnemyKind, over: Partial<Enemy> = {}): Enemy {
  const { ship, field } = state;
  const made: Enemy = {
    id: state.nextId++,
    kind,
    pattern: 'straight',
    x: field.w * 0.7,
    y: ship.y,
    baseY: ship.y,
    age: 0,
    size: 0.5,
    hp: ENEMIES[kind].hp,
    vx: 0,
    freq: 3,
    sway: 0,
    flash: 0,
    ...over,
  };
  state.enemies.push(made);
  return made;
}

const onShip = ({ ship }: State) => ({ x: ship.x, y: ship.y });

type Input = Partial<Controls> | ((state: State, tick: number) => Partial<Controls>);

/** Steps until `done`, or for `seconds`. */
function run(
  state: State,
  seconds: number,
  input: Input = {},
  done: (state: State) => boolean = () => false,
) {
  const events: HeroEvent[] = [];
  const ticks = Math.round(seconds / STEP);
  for (let tick = 0; tick < ticks && !done(state); tick++) {
    events.push(...step(state, { ...IDLE, ...(typeof input === 'function' ? input(state, tick) : input) }));
  }
  return events;
}

const of = <T extends HeroEvent['type']>(events: HeroEvent[], type: T) =>
  events.filter((event): event is Extract<HeroEvent, { type: T }> => event.type === type);

/** Ticks on which the guns went off during `seconds` of holding the trigger. */
function firingTicks(levels: Partial<Levels>, seconds: number): number[] {
  const state = quiet();
  Object.assign(state.levels, levels);
  const ticks: number[] = [];
  for (let tick = 0; tick < seconds / STEP; tick++) {
    if (of(step(state, { ...IDLE, fire: true }), 'fire').length > 0) ticks.push(tick);
  }
  return ticks;
}

/** Every enemy a wave sends, with the tick it came on. They are taken away at once, so none gets in the way. */
function census(state: State): { tick: number; enemy: Enemy }[] {
  const { wave } = state;
  const sent: { tick: number; enemy: Enemy }[] = [];
  for (let tick = 0; state.phase === 'fight' && state.wave === wave; tick++) {
    step(state, IDLE);
    sent.push(...state.enemies.splice(0).map((one) => ({ tick, enemy: one })));
  }
  return sent;
}

describe.each([
  ['1280x800', WIDE],
  ['390x844', PHONE],
])('Merchant Hero speeds at %s', (_, field) => {
  it('flies .72 of the width and .9 of the height per second', () => {
    const state = quiet(field);
    const { x, y } = state.ship;
    run(state, 0.5, { x: 1, y: -1 });
    expect(state.ship.x - x).toBeCloseTo(0.36 * field.w, 5);
    expect(y - state.ship.y).toBeCloseTo(0.45 * field.h, 5);
  });

  it('keeps the ship in the left 62 % of the field', () => {
    const state = quiet(field);
    const { w, h } = state.ship;
    run(state, 3, { x: 1, y: 1 });
    expect(state.ship).toMatchObject({ x: field.w * 0.62, y: field.h });
    run(state, 3, { x: -1, y: -1 });
    expect(state.ship).toMatchObject({ x: w * 0.4, y: h });
  });

  it('shoots at 1.15 widths per second', () => {
    const state = quiet(field);
    step(state, { ...IDLE, presses: 1 });
    expect(state.bolts[0]?.vx).toBeCloseTo(1.15 * field.w, 6);
  });

  it.each([
    ['comet', 0.26, 0.02],
    ['phantom', 0.16, 0.012],
    ['drone', 0.2, 0.02],
  ] as const)('sends each %s faster in later waves', (kind, base, ramp) => {
    for (const wave of [1, 4, 12]) {
      const sent = [1, 2, 3, 4, 5, 6].flatMap((seed) => census(atWave(wave, field, seed)));
      const speeds = sent.filter((s) => s.enemy.kind === kind).map((s) => -s.enemy.vx / field.w);
      expect(speeds.length).toBeGreaterThan(0);
      for (const speed of speeds) expect(speed).toBeCloseTo(base + ramp * wave, 6);
    }
  });

  it('fires boss shots at .52 widths per second', () => {
    const state = atWave(5, field);
    run(state, 20, {}, (s) => s.shots.length > 0);
    expect(state.shots).toHaveLength(5);
    for (const { vx, vy } of state.shots) expect(Math.hypot(vx, vy)).toBeCloseTo(0.52 * field.w, 6);
  });
});

describe('Merchant Hero ship', () => {
  it('closes in on a finger and stops there', () => {
    const state = quiet();
    const from = state.ship.x;
    const aim = { x: 6, y: 8 };
    step(state, { ...IDLE, aim });
    expect(state.ship.x - from).toBeCloseTo((6 - from) * 16 * STEP, 6);
    run(state, 1, { aim });
    expect(state.ship.x).toBeCloseTo(6, 3);
    expect(state.ship.y).toBeCloseTo(8, 3);
  });

  it('does not follow a finger past its reach', () => {
    const state = quiet();
    run(state, 2, { aim: { x: WIDE.w, y: -5 } });
    expect(state.ship.x).toBeCloseTo(WIDE.w * 0.62, 3);
    expect(state.ship.y).toBeCloseTo(state.ship.h, 3);
  });

  it('fires every .3 s, and 18 % sooner per level', () => {
    const gap = (level: number) => {
      const ticks = firingTicks({ firerate: level }, 10);
      return (((ticks.at(-1) ?? 0) - (ticks[0] ?? 0)) / (ticks.length - 1)) * STEP;
    };
    // A shot waits for the next step, so gaps are up to one step longer than the rule.
    for (const [level, seconds] of [
      [0, 0.3],
      [1, 0.246],
      [3, 0.1654],
      [6, 0.0912],
    ] as const) {
      expect(gap(level)).toBeGreaterThanOrEqual(seconds - 1e-3);
      expect(gap(level)).toBeLessThanOrEqual(seconds + STEP + 1e-3);
    }
  });

  it('adds a bolt per spread level, .12 rad apart and centred', () => {
    for (const level of [0, 1, 6]) {
      const state = quiet();
      state.levels.spread = level;
      step(state, { ...IDLE, presses: 1 });
      const angles = state.bolts.map(({ vx, vy }) => Math.atan2(vy, vx));
      expect(angles).toHaveLength(1 + level);
      expect(angles.reduce((a, b) => a + b, 0)).toBeCloseTo(0, 6);
      for (let i = 1; i < angles.length; i++) {
        expect((angles[i] ?? 0) - (angles[i - 1] ?? 0)).toBeCloseTo(0.12, 6);
      }
    }
  });

  it('fires once per press, whatever the cooldown, unless auto-fire does the work', () => {
    const state = quiet();
    expect(of(step(state, { ...IDLE, presses: 3 }), 'fire')).toHaveLength(3);
    const auto = quiet();
    expect(step(auto, { ...IDLE, toggleAuto: true })).toContainEqual({ type: 'autoFire', on: true });
    expect(of(step(auto, { ...IDLE, presses: 3 }), 'fire')).toHaveLength(0);
    expect(of(run(auto, 1.5), 'fire').length).toBeGreaterThanOrEqual(4);
    step(auto, { ...IDLE, toggleAuto: true });
    expect(of(run(auto, 1), 'fire')).toHaveLength(0);
  });
});

describe('Merchant Hero shield', () => {
  it.each([
    [0, 100, 14, 2.4],
    [2, 180, 26, 3.8],
    [6, 340, 50, 6.6],
  ])('at level %i holds %i, regains %i per second and lasts %f s', (level, max, regen, seconds) => {
    const state = quiet();
    state.levels.shield = level;
    state.shield = 60;
    const events = [...step(state, { ...IDLE, shield: true })];
    expect(events).toContainEqual({ type: 'shieldUp' });
    let up = 1;
    while (state.shieldFor > 0) {
      step(state, IDLE);
      up++;
    }
    expect(Math.abs(up * STEP - seconds)).toBeLessThan(2 * STEP);
    // Nothing comes back while it is up.
    expect(state.shield).toBeCloseTo(10, 6);
    run(state, 1);
    expect(state.shield).toBeCloseTo(10 + regen, 4);
    run(state, 30);
    expect(state.shield).toBe(max);
  });

  it('needs a charge of 50 and cannot be raised twice', () => {
    const low = quiet();
    low.shield = 49;
    expect(of(step(low, { ...IDLE, shield: true }), 'shieldUp')).toHaveLength(0);
    const state = quiet();
    expect(of(run(state, 1, { shield: true }), 'shieldUp')).toHaveLength(1);
    expect(state.shield).toBe(50);
  });

  it.each([
    ['comet', 60],
    ['phantom', 150],
    ['drone', 30],
  ] as const)('turns a %s into half its points', (kind, points) => {
    const state = quiet();
    state.combo = 3;
    step(state, { ...IDLE, shield: true });
    enemy(state, kind, onShip(state));
    expect(of(step(state, IDLE), 'block')).toMatchObject([{ points: points * 3 }]);
    expect(state).toMatchObject({ score: points * 3, hull: 100, combo: 3, hurt: false, enemies: [] });
  });

  it('soaks up boss shots without points', () => {
    const state = quiet();
    step(state, { ...IDLE, shield: true });
    state.shots.push({ ...onShip(state), vx: 0, vy: 0, r: 0.1 });
    step(state, IDLE);
    expect(state).toMatchObject({ score: 0, hull: 100, shots: [] });
  });
});

describe('Merchant Hero damage', () => {
  it.each([
    ['comet', 22],
    ['phantom', 28],
    ['drone', 16],
  ] as const)('a %s costs %i hull, the combo, and earns nothing', (kind, damage) => {
    const state = quiet();
    state.combo = 5;
    enemy(state, kind, onShip(state));
    expect(step(state, IDLE)).toContainEqual({ type: 'hurt', damage });
    expect(state).toMatchObject({ hull: 100 - damage, combo: 1, hurt: true, score: 0, enemies: [] });
  });

  it('a boss shot costs 20 hull', () => {
    const state = quiet();
    state.shots.push({ ...onShip(state), vx: 0, vy: 0, r: 0.1 });
    step(state, IDLE);
    expect(state.hull).toBe(80);
  });

  it('nothing hurts for .9 s after a hit, but whatever touches the ship is still used up', () => {
    const state = quiet();
    const ram = () => {
      enemy(state, 'drone', onShip(state));
      step(state, IDLE);
      expect(state.enemies).toHaveLength(0);
      return state.hull;
    };
    expect(ram()).toBe(84);
    run(state, 0.8);
    expect(ram()).toBe(84);
    run(state, 0.1);
    expect(ram()).toBe(68);
  });

  it('ends the run at no hull, even when the last enemy of the wave did it', () => {
    const state = quiet();
    state.spawnLeft = 0;
    state.hull = 10;
    enemy(state, 'comet', onShip(state));
    const events = step(state, IDLE);
    expect(events.at(-1)).toEqual({ type: 'crash' });
    expect(of(events, 'cleared')).toHaveLength(0);
    expect(state).toMatchObject({ phase: 'over', hull: 0 });
    const ended = structuredClone(state);
    run(state, 1, { x: 1, fire: true });
    expect(state).toEqual({ ...ended, tick: state.tick });
  });
});

describe('Merchant Hero enemies', () => {
  it.each([
    ['comet', 1, 120],
    ['phantom', 3, 300],
    ['drone', 1, 60],
  ] as const)('a %s takes %i hits and pays %i times the combo', (kind, hits, points) => {
    const state = quiet();
    state.combo = 4;
    enemy(state, kind);
    const events = run(state, 5, { fire: true }, (s) => s.enemies.length === 0);
    expect(of(events, 'hit')).toHaveLength(hits);
    expect(of(events, 'kill')).toMatchObject([{ kind, points: points * 4 }]);
    expect(state.score).toBe(points * 4);
  });

  it('moves the way its pattern says', () => {
    const state = quiet();
    const high = { y: 8, baseY: 8, vx: -1 };
    const straight = enemy(state, 'comet', high);
    const dive = enemy(state, 'phantom', { ...high, pattern: 'dive' });
    const sine = enemy(state, 'drone', { ...high, pattern: 'sine', sway: 0.8, freq: 4 });
    const heights: number[] = [];
    run(state, 2, () => {
      heights.push(sine.y);
      return {};
    });
    expect(straight.y).toBe(8);
    // Closes 1.4 of the gap per second.
    expect(dive.y - state.ship.y).toBeCloseTo(3 * Math.exp(-1.4 * 2), 1);
    expect(Math.max(...heights)).toBeCloseTo(8.8, 2);
    expect(Math.min(...heights)).toBeCloseTo(7.2, 2);
  });

  it('that gets past the ship costs nothing and still ends the wave', () => {
    const state = quiet();
    state.spawnLeft = 0;
    enemy(state, 'comet', { x: 0.5, y: 1, vx: -4 });
    const events = run(state, 1, {}, (s) => s.phase !== 'fight');
    expect(of(events, 'cleared')).toMatchObject([{ flawless: true }]);
    expect(state.hull).toBe(100);
  });
});

describe('Merchant Hero waves', () => {
  it('sends 6 enemies and 2 more per wave, up to 26', () => {
    const sizes = [1, 2, 4, 9, 11, 16].map((wave) => census(atWave(wave)).length);
    expect(sizes).toEqual([8, 10, 14, 24, 26, 26]);
  });

  it('sends them 1 s apart, .05 s less per wave, down to .35 s', () => {
    for (const [wave, gap] of [
      [1, 0.95],
      [6, 0.7],
      [16, 0.35],
    ] as const) {
      const ticks = [...new Set(census(atWave(wave)).map((sent) => sent.tick))];
      expect((ticks[0] ?? 0) * STEP).toBeCloseTo(0.45, 1);
      for (let i = 1; i < ticks.length; i++) {
        expect(Math.abs(((ticks[i] ?? 0) - (ticks[i - 1] ?? 0)) * STEP - gap)).toBeLessThan(1.5 * STEP);
      }
    }
  });

  it('sends only diving phantoms in wave 3', () => {
    const sent = census(atWave(3));
    expect(new Set(sent.map(({ enemy: e }) => `${e.kind} ${e.pattern}`))).toEqual(new Set(['phantom dive']));
  });

  it('mixes half comets, three tenths drones and a fifth phantoms, with formations of any kind from wave 4', () => {
    const groups = (wave: number) => {
      const leaders = Array.from({ length: 60 }, (_, seed) => {
        const sent = census(atWave(wave, WIDE, seed));
        return sent.filter((s, i) => s.tick !== sent[i - 1]?.tick).map((s) => s.enemy);
      }).flat();
      const share = (test: (e: Enemy) => boolean) => leaders.filter(test).length / leaders.length;
      return { share, kinds: KINDS.map((kind) => share((e) => e.kind === kind)) };
    };
    const early = groups(2);
    const late = groups(6);
    for (const { kinds } of [early, late]) {
      [0.5, 0.2, 0.3].forEach((odds, i) => {
        expect(Math.abs((kinds[i] ?? 0) - odds)).toBeLessThan(0.06);
      });
    }
    // Before wave 4 only drones fly in formation, half of the time.
    expect(early.share((e) => e.pattern === 'formation' && e.kind !== 'drone')).toBe(0);
    expect(Math.abs(early.share((e) => e.pattern === 'formation') - 0.15)).toBeLessThan(0.05);
    expect(Math.abs(late.share((e) => e.pattern === 'formation') - (0.25 + 0.75 * 0.15))).toBeLessThan(0.06);
  });

  it('spaces a formation .13 of the height apart', () => {
    const sent = census(atWave(6)).filter((s) => s.enemy.pattern === 'formation');
    const trio = sent.filter((s) => s.tick === sent[0]?.tick).map((s) => s.enemy.baseY);
    expect(trio).toHaveLength(3);
    expect((trio[0] ?? 0) - (trio[1] ?? 0)).toBeCloseTo(1.3, 6);
    expect((trio[1] ?? 0) - (trio[2] ?? 0)).toBeCloseTo(1.3, 6);
  });

  it('pays 250 per wave, times the raised combo when nothing hit the ship', () => {
    const clear = (hurt: boolean, combo: number) => {
      const state = atWave(7);
      Object.assign(state, { spawnLeft: 0, hurt, combo });
      const events = step(state, IDLE);
      return { state, bonus: of(events, 'cleared')[0]?.bonus };
    };
    expect(clear(false, 2)).toMatchObject({ bonus: 250 * 7 * 3, state: { combo: 3, bestCombo: 3 } });
    expect(clear(true, 1)).toMatchObject({ bonus: 250 * 7, state: { combo: 1 } });
    expect(clear(false, 9)).toMatchObject({ bonus: 250 * 7 * 9, state: { combo: 9 } });
  });

  it('makes every fifth wave a boss and goes round the names again', () => {
    expect([1, 4, 5, 10, 15, 20].map((wave) => atWave(wave).boss?.kind)).toEqual([
      undefined,
      undefined,
      0,
      1,
      2,
      3,
    ]);
    expect(waveName(25)).toBe(waveName(5));
    expect(waveName(9)).toBe(waveName(1));
    expect(waveName(6)).not.toBe(waveName(1));
  });
});

describe('Merchant Hero bosses', () => {
  const arrived = (wave = 5) => {
    const state = atWave(wave);
    run(state, 10, {}, (s) => s.boss?.entered ?? true);
    return state;
  };

  it('have 60 hit points and 14 more per wave', () => {
    expect([5, 10, 20].map((wave) => atWave(wave).boss?.hp)).toEqual([130, 200, 340]);
  });

  it('cannot be hurt until they reach their post', () => {
    const state = atWave(5);
    const { boss } = state;
    if (!boss) throw new Error('Wave 5 has a boss');
    const shootIt = () => {
      state.bolts.push({ x: boss.x, y: boss.y, vx: 0, vy: 0, r: 0.1 });
      step(state, IDLE);
      return boss.hp;
    };
    // In the picture already, but not at its post yet.
    run(state, 10, {}, () => boss.x < WIDE.w * 0.9);
    expect(shootIt()).toBe(130);
    state.bolts = [];
    run(state, 10, {}, () => boss.entered);
    expect(boss.x).toBeCloseTo(WIDE.w * 0.74, 1);
    expect(shootIt()).toBe(129);
  });

  it('warn for .85 s, then fire five shots at the ship, .16 rad apart', () => {
    const state = arrived();
    state.ship.y = 2;
    run(state, 5, {}, (s) => (s.boss?.telegraph ?? 0) > 0);
    let warned = 0;
    let fired: HeroEvent[] = [];
    while (fired.length === 0 && warned < 200) {
      fired = of(step(state, IDLE), 'bossFire');
      warned++;
    }
    expect(Math.abs(warned * STEP - 0.85)).toBeLessThan(2 * STEP);
    const angles = state.shots
      .map(({ vx, vy }) => Math.atan2(vy, vx))
      .map((a) => (a < 0 ? a + 2 * Math.PI : a));
    expect(angles).toHaveLength(5);
    for (let i = 1; i < 5; i++) expect((angles[i] ?? 0) - (angles[i - 1] ?? 0)).toBeCloseTo(0.16, 6);
    const { boss, ship } = state;
    if (!boss) throw new Error('The boss is still there');
    expect(Math.tan(angles[2] ?? 0)).toBeCloseTo((ship.y - boss.y) / (ship.x - boss.x), 6);
  });

  it('wait 1.9 to 3 s between attacks', () => {
    const state = arrived();
    const attacks: number[] = [];
    run(state, 60, (s, tick) => {
      s.shots = [];
      if (s.boss?.telegraph === RULES.telegraph) attacks.push(tick * STEP);
      return {};
    });
    const waits = attacks.slice(1).map((time, i) => time - (attacks[i] ?? 0) - RULES.telegraph);
    expect(waits.length).toBeGreaterThan(10);
    expect(Math.min(...waits)).toBeGreaterThan(1.9 - 2 * STEP);
    expect(Math.max(...waits)).toBeLessThan(3 + 4 * STEP);
    expect(Math.max(...waits) - Math.min(...waits)).toBeGreaterThan(0.4);
  });

  it('pay 2,000 times the combo, and the wave bonus once', () => {
    const state = arrived();
    const { boss } = state;
    if (!boss) throw new Error('Wave 5 has a boss');
    Object.assign(state, { combo: 4, score: 0, hurt: false });
    boss.hp = 1;
    state.bolts = [{ x: boss.x, y: boss.y, vx: 0, vy: 0, r: 0.1 }];
    const events = run(state, 1);
    expect(of(events, 'bossDown')).toMatchObject([{ kind: 0, points: 8000 }]);
    expect(of(events, 'cleared')).toEqual([{ type: 'cleared', wave: 5, flawless: true, bonus: 250 * 5 * 5 }]);
    expect(state).toMatchObject({ score: 8000 + 6250, combo: 5, boss: null, shots: [] });
  });
});

describe('Merchant Hero upgrades', () => {
  const cleared = () => {
    const state = quiet();
    state.spawnLeft = 0;
    step(state, IDLE);
    return state;
  };

  it('are offered once the bonus has been read, and hold everything until one is picked', () => {
    const state = cleared();
    expect(of(run(state, 0.8, { pick: 'spread' }), 'offer')).toHaveLength(0);
    expect(of(run(state, 0.2), 'offer')).toHaveLength(1);
    const { ship, shield, levels } = structuredClone(state);
    expect(run(state, 5, { x: 1, fire: true, shield: true })).toEqual([]);
    expect(state).toMatchObject({ phase: 'upgrade', wave: 1, ship, shield, levels });
    expect(step(state, { ...IDLE, pick: 'spread' })).toEqual([
      { type: 'upgrade', key: 'spread' },
      { type: 'wave', wave: 2 },
    ]);
    expect(state).toMatchObject({ phase: 'fight', wave: 2, levels: { firerate: 0, spread: 1, shield: 0 } });
  });

  it('stop at level 6, and the vault also refills the shield', () => {
    const state = cleared();
    run(state, 1);
    state.levels = { firerate: 6, spread: 6, shield: 1 };
    state.shield = 5;
    const other = structuredClone(state);
    step(state, { ...IDLE, pick: 'shield' });
    expect(state).toMatchObject({ shield: 180, levels: { shield: 2 } });
    step(other, { ...IDLE, pick: 'firerate' });
    expect(other).toMatchObject({ wave: 2, shield: 5, levels: { firerate: 6 } });
  });
});

describe('Merchant Hero runs', () => {
  const played = (seed: number, field = WIDE) => {
    const state = createState(seed, field);
    run(state, 90, autoplay);
    return state;
  };

  it('repeat exactly for the same seed and the same inputs', () => {
    expect(played(5)).toEqual(played(5));
    expect(played(5).score).not.toBe(played(6).score);
  });

  it.each([
    ['1280x800', WIDE],
    ['390x844', PHONE],
  ])('can beat the first boss at %s', (_, field) => {
    for (const seed of [1, 2, 3]) expect(played(seed, field).wave).toBeGreaterThan(5);
  });
});
