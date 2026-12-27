import type { Field } from '../../engine/field.ts';
import { clamp } from '../../engine/math.ts';
import { chance, createRng, type Rng, random } from '../../engine/rng.ts';

/**
 * Everything here is in the original game's pixels, with y measured down from the top of the field, and
 * speeds are per step. That keeps every number below the same as in the original source.
 */
export const RULES = {
  gravity: 0.4,
  jump: -7.5,
  maxFall: 8,
  speedStart: 6,
  speedMax: 12,
  speedRamp: 0.5,
  gapStart: 260,
  gapMin: 130,
  gapRamp: 10,
  /** Points between level-ups. */
  level: 5,
  rainSteps: 180,
  ground: 80,
  pipeWidth: 75,
  pipeEvery: 350,
  /** Pipe edges stay this far from the top of the field and from the ground. */
  margin: 50,
  safeJump: 220,
  /** Special pipes only turn up above this score. */
  modesAfter: 5,
  warnAt: 280,
  biteAt: 200,
  biteDepth: 35,
  /** Far past the left edge of the widest picture. */
  gone: -2000,
  closeCall: 30,
  roomy: 60,
} as const;

export const DODO_X = 120;
/** Size against the ground and the ceiling, and for measuring close calls. */
export const DODO_R = 24;
/** Pipes are 4 px more forgiving. */
export const HIT_R = DODO_R - 4;

export type PipeMode = 'normal' | 'ghost' | 'wiggle_v' | 'wiggle_h' | 'drop' | 'chomp';

export interface Pipe {
  id: number;
  mode: PipeMode;
  /** Left edge before any wiggle. */
  x: number;
  /** Bottom end of the upper pipe before any movement. */
  top: number;
  gap: number;
  eyes: boolean;
  passed: boolean;
  warned: boolean;
  offsetX: number;
  offsetY: number;
  dropY: number;
  chompY: number;
}

export interface State {
  tick: number;
  rng: Rng;
  field: Field;
  phase: 'fly' | 'crashed';
  score: number;
  speed: number;
  gap: number;
  /** Steps of rain left. */
  rain: number;
  /** Pixels flown. */
  scroll: number;
  sinceSpawn: number;
  lastTop: number;
  nextId: number;
  pipes: Pipe[];
  dodo: { y: number; vy: number };
}

export interface Controls {
  flap: boolean;
}

/** What a passed pipe says about the run. `null` is most of them. */
export type Remark = 'chargebackWon' | 'hostileAvoided' | 'closeCall' | 'easy' | 'normal' | null;

export type FlappyEvent =
  | { type: 'flap' }
  | { type: 'warn'; pipe: number }
  | { type: 'bite'; pipe: number }
  | { type: 'pass'; remark: Remark }
  | { type: 'levelUp' }
  | { type: 'crash'; into: 'pipe' | 'ground' };

export function createState(seed: number, field: Field): State {
  return {
    tick: 0,
    rng: createRng(seed),
    field,
    phase: 'fly',
    score: 0,
    speed: RULES.speedStart,
    gap: RULES.gapStart,
    rain: 0,
    scroll: 0,
    sinceSpawn: RULES.pipeEvery,
    lastTop: 0,
    nextId: 1,
    pipes: [],
    dodo: { y: field.h / 2, vy: 0 },
  };
}

/** Where a pipe's four edges are right now, with every movement applied. */
export function edges(pipe: Pipe): { left: number; right: number; top: number; bottom: number } {
  const left = pipe.x + pipe.offsetX;
  return {
    left,
    right: left + RULES.pipeWidth,
    top: pipe.top + pipe.offsetY + pipe.chompY + pipe.dropY,
    bottom: pipe.top + pipe.gap + pipe.offsetY - pipe.chompY,
  };
}

export function step(state: State, input: Controls): FlappyEvent[] {
  const events: FlappyEvent[] = [];
  state.rain = Math.max(0, state.rain - 1);
  if (state.phase === 'crashed') fall(state);
  else fly(state, input, events);
  state.tick++;
  return events;
}

function fly(state: State, input: Controls, events: FlappyEvent[]): void {
  const { dodo } = state;
  if (input.flap) {
    dodo.vy = RULES.jump;
    events.push({ type: 'flap' });
  }
  state.sinceSpawn += state.speed;
  if (state.sinceSpawn >= RULES.pipeEvery) spawnPipe(state);
  for (const pipe of state.pipes) {
    animatePipe(state, pipe, events);
    pipe.x -= state.speed;
    if (hits(state, pipe)) {
      crash(state, 'pipe', events);
      return;
    }
    if (!pipe.passed && edges(pipe).right < DODO_X) passPipe(state, pipe, events);
  }
  state.pipes = state.pipes.filter((pipe) => pipe.x + RULES.pipeWidth >= RULES.gone);
  state.scroll += state.speed;
  moveDodo(state, events);
}

function spawnPipe(state: State): void {
  const { rng, field, gap } = state;
  state.sinceSpawn = 0;
  const min = RULES.margin;
  const max = field.h - RULES.ground - gap - RULES.margin;
  let top: number;
  if (state.pipes.length === 0) {
    top = clamp(Math.floor(field.h / 2 - gap / 2), min, max);
  } else {
    const from = Math.max(min, state.lastTop - RULES.safeJump);
    const to = Math.min(max, state.lastTop + RULES.safeJump);
    top = Math.floor(random(rng) * (to - from + 1) + from);
  }
  state.lastTop = top;
  state.pipes.push({
    id: state.nextId++,
    mode: rollMode(state),
    x: field.w,
    top,
    gap,
    eyes: chance(rng, 0.4),
    passed: false,
    warned: false,
    offsetX: 0,
    offsetY: 0,
    dropY: 0,
    chompY: 0,
  });
}

function rollMode({ rng, score }: State): PipeMode {
  const roll = random(rng);
  if (score <= RULES.modesAfter) return 'normal';
  if (roll > 0.92) return 'drop';
  if (roll > 0.85) return 'chomp';
  if (roll > 0.78) return 'ghost';
  if (roll > 0.65) return 'wiggle_v';
  if (roll > 0.55) return 'wiggle_h';
  return 'normal';
}

function animatePipe({ tick }: State, pipe: Pipe, events: FlappyEvent[]): void {
  switch (pipe.mode) {
    case 'normal':
    case 'ghost':
      break;
    case 'wiggle_v':
      pipe.offsetY = Math.sin(tick * 0.08) * 35;
      break;
    case 'wiggle_h':
      pipe.offsetX = Math.sin(tick * 0.12) * 20;
      break;
    case 'drop':
      pipe.dropY = Math.sin(tick * 0.1) * 40;
      if (!pipe.warned && pipe.x - DODO_X < RULES.warnAt) {
        pipe.warned = true;
        events.push({ type: 'warn', pipe: pipe.id });
      }
      break;
    case 'chomp':
      if (pipe.x - DODO_X < RULES.biteAt && pipe.x + RULES.pipeWidth > DODO_X) {
        if (pipe.chompY >= RULES.biteDepth) break;
        pipe.chompY += 2;
        if (tick % 8 === 0) events.push({ type: 'bite', pipe: pipe.id });
      } else if (pipe.chompY > 0) {
        pipe.chompY--;
      }
      break;
  }
}

function hits({ dodo }: State, pipe: Pipe): boolean {
  const { left, right, top, bottom } = edges(pipe);
  if (DODO_X + HIT_R <= left || DODO_X - HIT_R >= right) return false;
  return dodo.y - HIT_R < top || dodo.y + HIT_R > bottom;
}

function passPipe(state: State, pipe: Pipe, events: FlappyEvent[]): void {
  pipe.passed = true;
  state.score++;
  const levelUp = state.score % RULES.level === 0;
  if (levelUp) {
    state.speed = Math.min(RULES.speedMax, state.speed + RULES.speedRamp);
    state.gap = Math.max(RULES.gapMin, state.gap - RULES.gapRamp);
    state.rain = RULES.rainSteps;
    events.push({ type: 'levelUp' });
  }
  events.push({ type: 'pass', remark: remarkOn(state, pipe, levelUp) });
}

function remarkOn({ rng, dodo }: State, pipe: Pipe, levelUp: boolean): Remark {
  if (pipe.mode === 'drop') return 'chargebackWon';
  if (pipe.mode === 'chomp') return 'hostileAvoided';
  const { top, bottom } = edges(pipe);
  const above = Math.abs(dodo.y - DODO_R - top);
  const below = Math.abs(dodo.y + DODO_R - bottom);
  if (above < RULES.closeCall || below < RULES.closeCall) return 'closeCall';
  if (levelUp) return null;
  if (above > RULES.roomy && below > RULES.roomy && chance(rng, 0.3)) return 'easy';
  return chance(rng, 0.3) ? 'normal' : null;
}

function moveDodo(state: State, events: FlappyEvent[]): void {
  const { dodo, field } = state;
  dodo.vy += RULES.gravity;
  dodo.y += dodo.vy;
  // After the move, as in the original: the fastest real drop is maxFall plus one step of gravity.
  dodo.vy = Math.min(RULES.maxFall, dodo.vy);
  const floor = field.h - RULES.ground - DODO_R;
  if (dodo.y >= floor) {
    dodo.y = floor;
    crash(state, 'ground', events);
  } else if (dodo.y <= DODO_R) {
    dodo.y = DODO_R;
    dodo.vy = 0;
  }
}

function crash(state: State, into: 'pipe' | 'ground', events: FlappyEvent[]): void {
  state.phase = 'crashed';
  state.dodo.vy = into === 'pipe' ? -6 : -4;
  events.push({ type: 'crash', into });
}

/** The tumble to the ground after a crash, for show. */
function fall({ dodo, field }: State): void {
  const floor = field.h - RULES.ground - DODO_R;
  dodo.vy += RULES.gravity;
  dodo.y += dodo.vy;
  if (dodo.y < floor) return;
  dodo.y = floor;
  dodo.vy = dodo.vy > 2 ? dodo.vy * -0.35 : 0;
}
