import { describe, expect, it } from 'vitest';
import { createAutoplay } from './autoplay.ts';
import { LEVELS, type Level, levelAt, type Point } from './levels.ts';
import {
  type Controls,
  createState,
  DODO,
  deckX,
  deckY,
  laserAt,
  RULES,
  type State,
  type SuperEvent,
  secondsLeft,
  step,
  unlocked,
} from './sim.ts';

const IDLE: Controls = { x: 0, jumps: 0, held: false };
const RIGHT: Controls = { ...IDLE, x: 1 };
const JUMP: Controls = { x: 0, jumps: 1, held: true };
const HOLD: Controls = { ...IDLE, held: true };

/** A state with nothing in the way of the dodo but the ground. */
function calm(level = 0): State {
  const state = createState(1, level);
  for (const foe of state.foes) foe.out = true;
  state.taken.fill(true);
  return state;
}

function run(state: State, steps: number, input: Controls = IDLE): SuperEvent[] {
  const events: SuperEvent[] = [];
  for (let i = 0; i < steps; i++) events.push(...step(state, i > 0 ? { ...input, jumps: 0 } : input));
  return events;
}

/** Steps until something of this type happens, and returns that event. */
function until<T extends SuperEvent['type']>(
  state: State,
  type: T,
  input: Controls = IDLE,
  limit = 60 * 200,
): Extract<SuperEvent, { type: T }> {
  for (let i = 0; i < limit; i++) {
    const found = step(state, input).find((event) => event.type === type);
    if (found) return found as Extract<SuperEvent, { type: T }>;
  }
  throw new Error(`No ${type} in ${limit} steps`);
}

function place(state: State, x: number, y: number, grounded = true): void {
  Object.assign(state.dodo, { x, y, vx: 0, vy: 0, grounded, deck: -1 });
}

const types = (events: SuperEvent[]) => events.map(({ type }) => type);

describe('moving', () => {
  it('reaches full speed and stops again', () => {
    const state = calm();
    run(state, 20, RIGHT);
    expect(state.dodo.vx).toBeCloseTo(RULES.run);
    run(state, 20);
    expect(state.dodo.vx).toBe(0);
  });

  it('is stopped by a wall but steps up a low edge', () => {
    const state = calm();
    place(state, 17, 0);
    run(state, 60, RIGHT);
    expect(state.dodo.x).toBeCloseTo(18 - DODO.half);
    place(state, 17.6, 1.6 - RULES.ledge + 0.05, false);
    state.dodo.vx = RULES.run;
    step(state, RIGHT);
    expect(state.dodo).toMatchObject({ y: 1.6, grounded: true });
  });

  it('jumps higher the longer jump is held', () => {
    const height = (hold: number) => {
      const state = calm();
      run(state, hold, JUMP);
      let top = 0;
      for (let i = 0; i < 90; i++) {
        step(state, IDLE);
        top = Math.max(top, state.dodo.y);
      }
      return top;
    };
    expect(height(3)).toBeLessThan(height(12));
    expect(height(12)).toBeLessThan(height(40));
  });

  it('still jumps just after running off an edge, and when jump comes just before landing', () => {
    const late = calm();
    place(late, 18 - 0.4, 1.6);
    Object.assign(late.dodo, { grounded: false, coyote: 2 });
    expect(types(step(late, JUMP))).toContain('jump');

    const early = calm();
    place(early, 6, 0.3, false);
    early.dodo.vy = -6;
    expect(types(run(early, RULES.buffer, { ...JUMP, held: false }))).toContain('jump');
  });

  it('is carried by belts and platforms', () => {
    const state = calm(1);
    place(state, 60, 5);
    run(state, 60);
    expect(state.dodo.x).toBeCloseTo(60 - 2.2, 0);

    const tray = levelAt(1).decks[0];
    if (!tray) throw new Error('The vault has no tray');
    place(state, deckX(tray, state.tick) + 1.5, deckY(tray, state.tick) + 0.2, false);
    until(state, 'land');
    const offset = state.dodo.x - deckX(tray, state.tick);
    run(state, 100);
    expect(state.dodo.x - deckX(tray, state.tick)).toBeCloseTo(offset);
  });
});

describe('the cape', () => {
  it('glides while jump is held on the way down, and not for longer than its limit', () => {
    const state = calm();
    place(state, 6, 40, false);
    state.dodo.coyote = 0;
    let glided = 0;
    for (let i = 0; i < 200; i++) {
      step(state, HOLD);
      if (!state.dodo.gliding) continue;
      glided++;
      expect(state.dodo.vy).toBeGreaterThanOrEqual(-RULES.glideFall - 0.001);
    }
    expect(glided).toBe(RULES.glide);
    expect(state.dodo.vy).toBeLessThan(-RULES.glideFall * 3);
  });

  it('folds when jump is let go and has its full time back after landing', () => {
    const state = calm();
    place(state, 6, 6, false);
    state.dodo.coyote = 0;
    run(state, 30, HOLD);
    expect(state.dodo.glide).toBe(RULES.glide - 30);
    run(state, 1);
    expect(state.dodo.gliding).toBe(false);
    until(state, 'land');
    expect(state.dodo.glide).toBe(RULES.glide);
  });

  it('is carried up by a draft for as long as jump is held', () => {
    const state = calm(2);
    const draft = levelAt(2).drafts[1];
    if (!draft) throw new Error('The heights have no draft');
    place(state, draft.x + draft.w / 2, draft.y + 1, false);
    state.dodo.coyote = 0;
    run(state, 90, HOLD);
    expect(state.dodo.y).toBeGreaterThan(draft.y + 6);
    expect(state.dodo.glide).toBe(RULES.glide);
  });

  it('is thrown up by springs without holding anything', () => {
    const state = calm();
    const spring = levelAt(0).decks.find(({ kind }) => kind === 'spring');
    if (!spring) throw new Error('The street has no spring');
    place(state, spring.x + spring.w / 2, spring.y + 1, false);
    until(state, 'spring');
    let top = 0;
    for (let i = 0; i < 60; i++) {
      step(state, IDLE);
      top = Math.max(top, state.dodo.y);
    }
    expect(top - spring.y).toBeGreaterThan(5);
  });
});

describe('danger', () => {
  /** Puts the dodo on top of, or next to, the first foe of a kind. */
  function meet(state: State, kind: 'bot' | 'parcel' | 'phish', above: number): void {
    const foe = state.foes.find((it) => it.kind === kind);
    if (!foe) throw new Error(`No ${kind} here`);
    foe.out = false;
    place(state, foe.x, foe.y + above, above === 0);
    if (above > 0) state.dodo.vy = -5;
  }

  it('bops bots and phish from above, worth more in one go', () => {
    const state = calm();
    meet(state, 'bot', 0.8);
    expect(types(step(state, IDLE))).toContain('knock');
    expect(state).toMatchObject({ score: RULES.points.foe, lives: RULES.lives });
    expect(state.dodo.vy).toBeGreaterThan(0);
    meet(state, 'phish', 0.6);
    step(state, IDLE);
    expect(state.score).toBe(RULES.points.foe * 3);
  });

  it('bops two at once when it comes down on both', () => {
    const state = calm();
    const [left, right] = state.foes.filter(({ kind }) => kind === 'bot').slice(-2);
    if (!left || !right) throw new Error('The street has no pair of bots');
    // The step in which the ends of their patrols are closest.
    Object.assign(left, { out: false, phase: 0.5 });
    Object.assign(right, { out: false, phase: 0 });
    place(state, 269.1, left.y + 0.8, false);
    state.dodo.vy = -5;
    expect(types(step(state, IDLE))).toEqual(['knock', 'knock']);
    expect(state).toMatchObject({ score: RULES.points.foe * 3, lives: RULES.lives });
  });

  it('cannot bop a chargeback', () => {
    const state = calm();
    meet(state, 'parcel', 0.9);
    expect(types(step(state, IDLE))).toContain('lose');
    expect(state.lives).toBe(RULES.lives - 1);
  });

  it('loses a life to a touch from the side, then is safe for a moment', () => {
    const state = calm();
    meet(state, 'bot', 0);
    expect(step(state, IDLE)).toContainEqual({ type: 'lose', cause: 'hit', lives: 2 });
    until(state, 'respawn');
    expect(state.safe).toBe(RULES.safe);
    meet(state, 'bot', 0);
    step(state, IDLE);
    expect(state.lives).toBe(2);
  });

  it('takes one hit with a shield and loses only that', () => {
    const state = calm();
    state.shield = true;
    meet(state, 'bot', 0);
    expect(types(step(state, IDLE))).toContain('shieldLost');
    expect(state).toMatchObject({ lives: RULES.lives, shield: false, phase: 'run' });
  });

  it('runs through everything during an Instant Payout, faster than usual', () => {
    const state = calm();
    state.payout = RULES.payout;
    meet(state, 'parcel', 0);
    expect(types(step(state, IDLE))).toContain('knock');
    expect(state.lives).toBe(RULES.lives);
    place(state, -8, 0);
    run(state, 20, RIGHT);
    expect(state.dodo.vx).toBeCloseTo(RULES.run * RULES.payoutSpeed);
    run(state, RULES.payout);
    expect(state.payout).toBe(0);
  });

  it('is hit by a laser only while it is on', () => {
    const level = levelAt(1);
    const laser = level.lasers[0];
    if (!laser) throw new Error('The vault has no laser');
    const lives = (on: boolean) => {
      const state = calm(1);
      while (laserAt(laser, state.tick + 1).on !== on) state.tick++;
      place(state, laser.x, laser.y);
      step(state, IDLE);
      return state.lives;
    };
    expect(lives(false)).toBe(RULES.lives);
    expect(lives(true)).toBe(RULES.lives - 1);
  });

  it('drops the dodo through a slab that has crumbled, and mends it', () => {
    const state = calm(2);
    const index = levelAt(2).decks.findIndex(({ kind }) => kind === 'slab');
    const slab = levelAt(2).decks[index];
    if (!slab) throw new Error('The heights have no slab');
    place(state, slab.x + slab.w / 2, slab.y + 0.2, false);
    until(state, 'crumble');
    run(state, RULES.crumble - 5);
    expect(state.dodo.grounded).toBe(true);
    expect(until(state, 'lose')).toMatchObject({ cause: 'fall' });
    until(state, 'respawn');
    expect(state.crumbled[index]).toBe(0);
  });
});

describe('lives, checkpoint and clock', () => {
  it('starts a level with nothing saved, and comes back at the cash point once it has been passed', () => {
    const state = calm();
    const { start, checkpoint } = levelAt(0);
    state.dodo.y = -20;
    until(state, 'respawn');
    expect([state.dodo.x, state.dodo.y]).toEqual(start);
    place(state, checkpoint[0] - 0.5, checkpoint[1]);
    until(state, 'checkpoint', RIGHT, 60);
    expect(state.score).toBe(RULES.points.checkpoint);
    place(state, 200, -20, false);
    until(state, 'respawn');
    expect([state.dodo.x, state.dodo.y]).toEqual(checkpoint);
  });

  it('keeps coins and knocked out foes as they were', () => {
    const state = createState(1);
    until(state, 'coin', RIGHT);
    const { taken, score } = structuredClone(state);
    const [foe] = state.foes;
    if (foe) foe.out = true;
    state.dodo.y = -20;
    until(state, 'respawn');
    expect(state).toMatchObject({ taken, score });
    expect(state.foes[0]?.out).toBe(true);
  });

  it('ends the run with the third life', () => {
    const state = calm();
    for (const left of [2, 1, 0]) {
      state.dodo.y = -20;
      expect(until(state, 'lose').lives).toBe(left);
      if (left > 0) until(state, 'respawn');
    }
    expect(state).toMatchObject({ phase: 'over', won: false });
  });

  it('warns before the cut-off, costs a life when it passes, and gives the time back', () => {
    const state = calm();
    until(state, 'hurry');
    expect(secondsLeft(state)).toBe(RULES.hurry);
    until(state, 'second');
    expect(secondsLeft(state)).toBe(10);
    expect(until(state, 'lose')).toEqual({ type: 'lose', cause: 'late', lives: 2 });
    until(state, 'respawn');
    expect(secondsLeft(state)).toBe(levelAt(0).seconds);
  });

  it('does not turn the clock back after any other loss', () => {
    const state = calm();
    run(state, 60 * 20);
    state.dodo.y = -20;
    until(state, 'respawn');
    expect(secondsLeft(state)).toBeLessThanOrEqual(levelAt(0).seconds - 20);
  });
});

describe('banking', () => {
  function finish(state: State): Extract<SuperEvent, { type: 'bank' }> {
    const [x, y] = levelAt(state.level).box;
    place(state, x - 3, y);
    return until(state, 'bank', RIGHT, 120);
  }

  it('turns the time that is left into points and moves on to the next level', () => {
    const state = calm();
    run(state, 60 * 30);
    const { seconds, bonus } = finish(state);
    expect(seconds).toBe(secondsLeft(state));
    expect(bonus).toBe(seconds * RULES.points.second);
    expect(state.score).toBe(RULES.points.level + bonus);
    expect(until(state, 'level')).toEqual({ type: 'level', level: 1 });
    expect(state).toMatchObject({ level: 1, phase: 'run', checkpoint: false, settled: 1 });
    expect(secondsLeft(state)).toBe(levelAt(1).seconds);
    expect([state.dodo.x, state.dodo.y]).toEqual(levelAt(1).start);
  });

  it('wins after the last level, with points for every life', () => {
    const state = calm(LEVELS.length - 1);
    finish(state);
    const { score } = state;
    run(state, RULES.bank);
    expect(state).toMatchObject({ phase: 'over', won: true, settled: 1 });
    expect(state.score).toBe(score + RULES.lives * RULES.points.life);
  });

  it('unlocks one level after another and never takes one back', () => {
    expect(unlocked(0)).toBe(1);
    expect(unlocked(0, 0)).toBe(2);
    expect(unlocked(2, 1)).toBe(3);
    expect(unlocked(3, 0)).toBe(3);
    expect(unlocked(3, 2)).toBe(3);
  });

  it('scores coins, receipts and power-ups once', () => {
    const state = createState(1);
    for (const foe of state.foes) foe.out = true;
    const { coins, receipts, bubbles } = levelAt(0);
    const visit = ([x, y]: Point) => {
      place(state, x, y - DODO.h / 2, false);
      return types(step(state, IDLE));
    };
    const [coin] = coins;
    const [receipt] = receipts;
    const [bubble] = bubbles;
    if (!coin || !receipt || !bubble) throw new Error('The street is empty');
    expect(visit(coin)).toContain('coin');
    expect(state).toMatchObject({ score: RULES.points.coin, coins: 1 });
    expect(visit(coin)).not.toContain('coin');
    expect(visit(receipt)).toContain('receipt');
    expect(state.filed).toBe(1);
    expect(visit([bubble.x, bubble.y])).toContain('power');
    expect(state.shield).toBe(true);
  });
});

/** Walking, waiting, jumps of every length, and a rise on a draft that ends in the air. */
const MOVES: { x: number; hold: number; steps: number }[] = [
  ...[-1, 1].map((x) => ({ x, hold: 0, steps: 12 })),
  { x: 0, hold: 0, steps: 40 },
  { x: 0, hold: 100, steps: 100 },
  ...[3, 14, 34, 60, 100].map((hold) => ({ x: 1, hold, steps: 300 })),
  ...[14, 60].flatMap((hold) => [-1, 0].map((x) => ({ x, hold, steps: 300 }))),
];

/**
 * Tries every move from every place the dodo can get to, with nobody in the way. Coins and receipts picked up on any
 * of these trips are marked in the state that comes back.
 */
function explore(index: number): State {
  const origin = createState(1, index);
  for (const foe of origin.foes) foe.out = true;
  origin.safe = Infinity;
  const seen = new Set<string>();
  const open = [origin];
  for (let from = open.pop(); from; from = open.pop()) {
    for (const { x, hold, steps } of MOVES) {
      // `taken` and `receipts` stay shared on purpose.
      const state = { ...from, dodo: { ...from.dodo }, crumbled: from.crumbled.slice() };
      for (let i = 0; i < steps && state.phase === 'run'; i++) {
        step(state, { x, jumps: i === 0 && hold > 0 ? 1 : 0, held: i < hold });
        if (i > 4 && hold > 0 && state.dodo.grounded) break;
      }
      const { dodo, phase, tick } = state;
      if (phase !== 'run') continue;
      // On something that moves, it also matters when.
      const when = dodo.deck >= 0 ? Math.floor(tick / 40) % 7 : 0;
      const key = `${Math.round(dodo.x)} ${Math.round(dodo.y)} ${dodo.grounded} ${when}`;
      if (seen.has(key)) continue;
      seen.add(key);
      open.push({ ...state, clock: origin.clock });
    }
  }
  return origin;
}

const solid = (level: Level, x: number, y: number) =>
  level.blocks.some((b) => x > b.x && x < b.x + b.w && y < b.y && y > (b.h === undefined ? -99 : b.y - b.h));

describe.each(LEVELS.map((level, index) => [level.id, level, index] as const))('%s', (_id, level, index) => {
  it('can be finished without losing a life', () => {
    const state = createState(7, index);
    const play = createAutoplay();
    while (state.phase === 'run') step(state, play(state));
    expect(state).toMatchObject({ phase: 'bank', lives: RULES.lives });
    expect(secondsLeft(state)).toBeGreaterThan(RULES.hurry);
  });

  it('has nothing to collect inside a wall', () => {
    const things = [...level.coins, ...level.receipts, ...level.bubbles.map(({ x, y }) => [x, y] as const)];
    for (const [x, y] of things) expect(solid(level, x, y), `${x}, ${y}`).toBe(false);
  });

  it('has nothing that is out of reach', () => {
    const { taken, receipts } = explore(index);
    expect(level.coins.filter((_, i) => !taken[i])).toEqual([]);
    expect(level.receipts.filter((_, i) => !receipts[i])).toEqual([]);
  });

  it('starts, saves and ends on firm ground, away from foes', () => {
    for (const [x, y] of [level.start, level.checkpoint, level.box]) {
      expect(solid(level, x + 0.01, y - 0.1), `ground at ${x}`).toBe(true);
      expect(solid(level, x + 0.01, y + 0.5), `room at ${x}`).toBe(false);
    }
    for (const [x, y] of [level.start, level.checkpoint]) {
      const close = level.foes.filter(
        (foe) => x > foe.x - 1 && x < foe.x + foe.reach + 1 && Math.abs(foe.y - y) < 2,
      );
      expect(close).toEqual([]);
    }
  });
});
