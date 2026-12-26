import type { Field } from '../../engine/field.ts';
import { STEP } from '../../engine/loop.ts';
import { clamp } from '../../engine/math.ts';
import { chance, createRng, int, type Rng, random, range } from '../../engine/rng.ts';

/** World units: the play area is `FIELD_H` tall including the ground strip, x runs right, y is height above ground. */
export const FIELD_H = 10;
export const GROUND = 1.6;

export const RULES = {
  /** Fractions of the field width per second. */
  speedStart: 0.42,
  speedMax: 0.98,
  speedRamp: 0.009,
  /** Metres per second at speed 1. */
  metres: 30,
  coin: 25,
  nearMiss: 60,
  nearMissGap: 0.7,
  milestone: 500,
  milestoneSpeed: 0.03,
  doubleJumpAt: 1000,
  gravity: 27,
  gravityHeld: 0.44,
  gravityDuck: 1.9,
  jump: 13.4,
  secondJump: 0.92,
  magnetSeconds: 6.5,
} as const;

export const DODO_H = 0.975;
export const DODO_W = DODO_H * 0.94;
const DUCK_H = DODO_H * 0.55;

export type ObstacleKind = 'cactus' | 'boulder' | 'invoice';

/** `x` is the left edge and `y` the bottom edge. */
export interface Obstacle {
  id: number;
  kind: ObstacleKind;
  x: number;
  y: number;
  w: number;
  h: number;
  passed: boolean;
  /** Smallest vertical gap seen while sharing the dodo's column. */
  gap: number;
}

export interface Pickup {
  id: number;
  magnet: boolean;
  x: number;
  y: number;
}

export interface State {
  tick: number;
  rng: Rng;
  field: Field;
  phase: 'run' | 'crashed';
  speed: number;
  distance: number;
  score: number;
  coins: number;
  combo: number;
  milestone: number;
  doubleJump: boolean;
  magnet: number;
  obstacleIn: number;
  coinIn: number;
  /** World units travelled. */
  scroll: number;
  nextId: number;
  obstacles: Obstacle[];
  pickups: Pickup[];
  dodo: {
    x: number;
    /** Height of the feet. */
    y: number;
    vy: number;
    h: number;
    grounded: boolean;
    ducking: boolean;
    jumps: number;
  };
}

export interface Controls {
  /** Jump presses since the last step. */
  jumps: number;
  jumpHeld: boolean;
  duck: boolean;
}

export type DashEvent =
  | { type: 'jump'; second: boolean }
  | { type: 'land' }
  | { type: 'nearMiss' }
  | { type: 'coin'; x: number; y: number }
  | { type: 'magnet'; x: number; y: number }
  | { type: 'milestone'; metres: number }
  | { type: 'doubleJump' }
  | { type: 'crash'; kind: ObstacleKind };

export const COIN_R = 0.28;

export function createState(seed: number, field: Field): State {
  return {
    tick: 0,
    rng: createRng(seed),
    field,
    phase: 'run',
    speed: RULES.speedStart,
    distance: 0,
    score: 0,
    coins: 0,
    combo: 0,
    milestone: 0,
    doubleJump: false,
    magnet: 0,
    obstacleIn: 1.8,
    coinIn: 2.4,
    scroll: 0,
    nextId: 1,
    obstacles: [],
    pickups: [],
    dodo: { x: field.w * 0.12, y: 0, vy: 0, h: DODO_H, grounded: true, ducking: false, jumps: 0 },
  };
}

export function step(state: State, input: Controls): DashEvent[] {
  const events: DashEvent[] = [];
  state.tick++;
  if (state.phase === 'crashed') {
    fall(state);
    return events;
  }
  travel(state);
  moveDodo(state, input, events);
  if (moveObstacles(state, events)) return events;
  movePickups(state, events);
  checkMilestones(state, events);
  return events;
}

function travel(state: State): void {
  const { rng } = state;
  state.speed = Math.min(RULES.speedMax, state.speed + RULES.speedRamp * STEP);
  state.scroll += state.speed * state.field.w * STEP;
  const metres = state.speed * STEP * RULES.metres;
  state.distance += metres;
  state.score += metres;

  state.obstacleIn -= STEP;
  if (state.obstacleIn <= 0) {
    spawnObstacle(state);
    state.obstacleIn = clamp(1.45 - state.speed * 0.7, 0.82, 1.4) + range(rng, 0.15, 0.65);
  }
  state.coinIn -= STEP;
  if (state.coinIn <= 0) {
    spawnCoinRun(state);
    state.coinIn = range(rng, 1.6, 3.2);
  }
}

function moveDodo(state: State, input: Controls, events: DashEvent[]): void {
  const { dodo } = state;
  for (let i = 0; i < input.jumps; i++) {
    if (dodo.grounded) {
      dodo.vy = RULES.jump;
      dodo.grounded = false;
      dodo.jumps = 1;
      events.push({ type: 'jump', second: false });
    } else if (state.doubleJump && dodo.jumps < 2) {
      dodo.vy = RULES.jump * RULES.secondJump;
      dodo.jumps = 2;
      events.push({ type: 'jump', second: true });
    }
  }
  dodo.ducking = input.duck;
  dodo.h = input.duck ? DUCK_H : DODO_H;

  let gravity = RULES.gravity;
  if (dodo.vy > 0 && input.jumpHeld) gravity *= RULES.gravityHeld;
  if (dodo.ducking && !dodo.grounded) gravity = RULES.gravity * RULES.gravityDuck;
  dodo.vy -= gravity * STEP;
  dodo.y += dodo.vy * STEP;
  if (dodo.y > 0) return;
  if (!dodo.grounded) events.push({ type: 'land' });
  dodo.y = 0;
  dodo.vy = 0;
  dodo.grounded = true;
  dodo.jumps = 0;
}

/** Returns true when the run ended. */
function moveObstacles(state: State, events: DashEvent[]): boolean {
  const { dodo } = state;
  const travelled = state.speed * state.field.w * STEP;
  for (const obstacle of state.obstacles) {
    obstacle.x -= travelled;
    if (obstacle.x < dodo.x + DODO_W && obstacle.x + obstacle.w > dodo.x) {
      const above = dodo.y - (obstacle.y + obstacle.h);
      const below = obstacle.y - (dodo.y + dodo.h);
      const gap = Math.max(above, below);
      if (gap < 0) {
        state.phase = 'crashed';
        dodo.vy = 7;
        dodo.grounded = false;
        events.push({ type: 'crash', kind: obstacle.kind });
        return true;
      }
      obstacle.gap = Math.min(obstacle.gap, gap);
    }
    if (!obstacle.passed && obstacle.x + obstacle.w < dodo.x) {
      obstacle.passed = true;
      if (obstacle.gap < RULES.nearMissGap) {
        state.combo++;
        state.score += RULES.nearMiss;
        events.push({ type: 'nearMiss' });
      }
    }
  }
  state.obstacles = state.obstacles.filter((o) => o.x + o.w > -3);
  return false;
}

function movePickups(state: State, events: DashEvent[]): void {
  const { dodo, field } = state;
  const travelled = state.speed * field.w * STEP;
  const cx = dodo.x + DODO_W / 2;
  const cy = dodo.y + dodo.h / 2;
  state.pickups = state.pickups.filter((pickup) => {
    pickup.x -= travelled;
    if (state.magnet > 0 && !pickup.magnet) {
      const dx = cx - pickup.x;
      const dy = cy - pickup.y;
      const distance = Math.hypot(dx, dy) || 1;
      if (distance < field.w * 0.42) {
        const pull = field.w * 1.4 * STEP;
        pickup.x += (dx / distance) * pull;
        pickup.y += (dy / distance) * pull;
      }
    }
    if (Math.hypot(cx - pickup.x, cy - pickup.y) < COIN_R + DODO_W / 2) {
      if (pickup.magnet) {
        state.magnet = RULES.magnetSeconds;
        events.push({ type: 'magnet', x: pickup.x, y: pickup.y });
      } else {
        state.coins++;
        state.score += RULES.coin;
        events.push({ type: 'coin', x: pickup.x, y: pickup.y });
      }
      return false;
    }
    return pickup.x > -3;
  });
  state.magnet = Math.max(0, state.magnet - STEP);
}

function checkMilestones(state: State, events: DashEvent[]): void {
  const reached = Math.floor(state.distance / RULES.milestone);
  if (reached > state.milestone) {
    state.milestone = reached;
    state.speed = Math.min(RULES.speedMax, state.speed + RULES.milestoneSpeed);
    events.push({ type: 'milestone', metres: reached * RULES.milestone });
  }
  if (!state.doubleJump && state.distance >= RULES.doubleJumpAt) {
    state.doubleJump = true;
    events.push({ type: 'doubleJump' });
  }
}

/** The tumble after a crash, for show. */
function fall(state: State): void {
  const { dodo } = state;
  if (dodo.grounded) return;
  dodo.vy -= RULES.gravity * 1.15 * STEP;
  dodo.y += dodo.vy * STEP;
  if (dodo.y > 0) return;
  dodo.y = 0;
  dodo.vy *= -0.4;
  dodo.grounded = Math.abs(dodo.vy) < 1.5;
}

function spawnObstacle(state: State): void {
  const { rng, field } = state;
  const roll = random(rng);
  const x = field.w + 0.25;
  const base = { id: state.nextId++, x, passed: false, gap: Infinity };
  let obstacle: Obstacle;
  if (state.distance > 120 && roll < 0.28) {
    const h = 0.675;
    const top = DODO_H * 1.55 + range(rng, 0, 0.4);
    obstacle = { ...base, kind: 'invoice', y: top - h, w: 1.1, h };
  } else if (state.distance > 60 && roll < 0.5) {
    const size = range(rng, 2, 3.2);
    obstacle = { ...base, kind: 'boulder', y: 0, w: size, h: size };
  } else {
    obstacle = { ...base, kind: 'cactus', y: 0, w: 0.575, h: range(rng, 1.6, 4) };
  }
  state.obstacles.push(obstacle);
  if (chance(rng, 0.7)) spawnCoinsAround(state, obstacle);
}

function addPickup(state: State, x: number, y: number, magnet = false): void {
  state.pickups.push({ id: state.nextId++, magnet, x, y });
}

/** Coins that reward threading the obstacle: an arc over it, or a low line past an invoice. */
function spawnCoinsAround(state: State, obstacle: Obstacle): void {
  const count = 3 + int(state.rng, 3);
  for (let i = 0; i < count; i++) {
    if (obstacle.kind === 'invoice') {
      addPickup(state, obstacle.x + obstacle.w + 0.25 + i * 0.9, DODO_H * 0.35);
      continue;
    }
    const t = i / (count - 1);
    const peak = obstacle.h + 1;
    addPickup(
      state,
      obstacle.x + obstacle.w / 2 + (t - 0.5) * 5,
      DODO_H * 0.6 + Math.sin(t * Math.PI) * peak,
    );
  }
}

function spawnCoinRun(state: State): void {
  const { rng, field } = state;
  const count = 3 + int(rng, 4);
  const y = DODO_H * range(rng, 0.4, 1.4);
  for (let i = 0; i < count; i++) addPickup(state, field.w + 0.4 + i * 1.1, y);
  if (chance(rng, 0.16)) addPickup(state, field.w + 0.4 + count * 1.1, DODO_H * range(rng, 0.6, 1.2), true);
}
