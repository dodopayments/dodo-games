import { STEP } from '../../engine/loop.ts';
import { clamp } from '../../engine/math.ts';
import { createRng, type Rng, random } from '../../engine/rng.ts';
import { type Deck, type FoeKind, type Laser, LEVELS, type Level, levelAt, type Power } from './levels.ts';

/** Lengths are in units, speeds in units per second, and every wait is in steps of 1/60 s. */
export const RULES = {
  run: 6.5,
  accel: 48,
  brake: 60,
  airAccel: 36,
  jump: 14.4,
  /** Gravity while rising with jump held, rising without it, and falling. */
  rise: 30,
  cut: 78,
  fall: 42,
  maxFall: 17,
  /** Speed of an open cape on the way down, and how hard it catches a fast fall. */
  glideFall: 1.7,
  glideCatch: 95,
  glide: 70,
  draft: 6.4,
  coyote: 6,
  buffer: 8,
  spring: 18.6,
  bop: 10.5,
  /** Feet this far below an edge still step up onto it. */
  ledge: 0.3,
  lives: 3,
  /** Steps of blinking after a hit or a restart. */
  safe: 96,
  payout: 300,
  payoutSpeed: 1.4,
  hurt: 72,
  bank: 170,
  crumble: 42,
  regrow: 210,
  /** Seconds left when the clock starts to press. */
  hurry: 30,
  points: {
    coin: 10,
    foe: 100,
    power: 50,
    checkpoint: 100,
    receipt: 500,
    second: 10,
    level: 1000,
    life: 500,
  },
  /** Foes bopped in one jump are worth more each time, up to this many times. */
  maxChain: 5,
} as const;

export const DODO = { half: 0.31, h: 1.1 } as const;
export const FOE_SIZE: Record<FoeKind, { half: number; h: number }> = {
  bot: { half: 0.44, h: 0.86 },
  parcel: { half: 0.5, h: 0.96 },
  phish: { half: 0.6, h: 0.66 },
};
const PICKUP = 0.8;
const STAND = -1;

export interface Foe {
  id: number;
  kind: FoeKind;
  x: number;
  y: number;
  /** -1 or 1. */
  facing: number;
  /** Where in its patrol it starts, 0 to 1. */
  phase: number;
  /** Knocked out, by a bop or by an Instant Payout. */
  out: boolean;
  mode: 'wait' | 'aim' | 'dive' | 'back';
  /** Steps spent in `mode`. */
  steps: number;
  tx: number;
  ty: number;
}

export interface State {
  tick: number;
  rng: Rng;
  level: number;
  phase: 'run' | 'hurt' | 'bank' | 'over';
  /** Steps left of `hurt` or `bank`. */
  wait: number;
  won: boolean;
  /** Steps until the cut-off. */
  clock: number;
  lives: number;
  score: number;
  coins: number;
  /** Receipts found in all levels of this run. */
  filed: number;
  /** Levels finished in this run. */
  settled: number;
  chain: number;
  checkpoint: boolean;
  taken: boolean[];
  receipts: boolean[];
  bubbles: boolean[];
  /** Steps since each deck was first stood on, 0 while it is whole. Only slabs count. */
  crumbled: number[];
  foes: Foe[];
  shield: boolean;
  safe: number;
  payout: number;
  dodo: {
    /** Middle of the body. */
    x: number;
    /** Height of the feet. */
    y: number;
    vx: number;
    vy: number;
    facing: number;
    grounded: boolean;
    /** Index of the deck under the feet, or -1. */
    deck: number;
    /** Conveyor speed under the feet. */
    belt: number;
    coyote: number;
    buffer: number;
    /** Steps of gliding left before landing. */
    glide: number;
    gliding: boolean;
    /** Thrown by a spring or a bop: letting go of jump does not cut it short. */
    thrown: boolean;
  };
}

export interface Controls {
  /** -1, 0 or 1. */
  x: number;
  /** Jump presses since the last step. */
  jumps: number;
  held: boolean;
}

export type LossCause = 'fall' | 'hit' | 'late';

export type SuperEvent =
  | { type: 'jump' }
  | { type: 'land'; speed: number }
  | { type: 'glide' }
  | { type: 'draft' }
  | { type: 'spring'; x: number; y: number }
  | { type: 'crumble'; deck: number }
  | { type: 'coin'; x: number; y: number }
  | { type: 'receipt'; x: number; y: number; found: number }
  | { type: 'power'; power: Power; x: number; y: number }
  | { type: 'knock'; kind: FoeKind; x: number; y: number; points: number; bopped: boolean }
  | { type: 'aim'; x: number; y: number }
  | { type: 'shieldLost' }
  | { type: 'lose'; cause: LossCause; lives: number }
  | { type: 'respawn' }
  | { type: 'checkpoint'; x: number; y: number }
  | { type: 'hurry' }
  | { type: 'second'; left: number }
  | { type: 'bank'; level: number; bonus: number; seconds: number }
  | { type: 'leave' }
  | { type: 'level'; level: number };

export const secondsLeft = (state: State) => Math.ceil(state.clock * STEP);

/** How many levels the menu offers after finishing one, given how many it offered before. */
export const unlocked = (before: number, finished = -1) =>
  clamp(Math.max(before, finished + 2), 1, LEVELS.length);

export function createState(seed: number, level = 0): State {
  const state: State = {
    tick: 0,
    rng: createRng(seed),
    level,
    phase: 'run',
    wait: 0,
    won: false,
    clock: 0,
    lives: RULES.lives,
    score: 0,
    coins: 0,
    filed: 0,
    settled: 0,
    chain: 0,
    checkpoint: false,
    taken: [],
    receipts: [],
    bubbles: [],
    crumbled: [],
    foes: [],
    shield: false,
    safe: 0,
    payout: 0,
    dodo: {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      facing: 1,
      grounded: true,
      deck: STAND,
      belt: 0,
      coyote: 0,
      buffer: 0,
      glide: RULES.glide,
      gliding: false,
      thrown: false,
    },
  };
  enterLevel(state, level);
  return state;
}

function enterLevel(state: State, index: number): void {
  const level = levelAt(index);
  state.level = index;
  state.phase = 'run';
  state.clock = level.seconds / STEP;
  state.checkpoint = false;
  state.taken = level.coins.map(() => false);
  state.receipts = level.receipts.map(() => false);
  state.bubbles = level.bubbles.map(() => false);
  state.foes = level.foes.map((plan, id) => ({
    id: index * 100 + id,
    kind: plan.kind,
    x: plan.x,
    y: plan.y,
    facing: -1,
    phase: random(state.rng),
    out: false,
    mode: 'wait',
    steps: 0,
    tx: 0,
    ty: 0,
  }));
  placeDodo(state, level);
  moveFoes(state, level, []);
}

/** Puts the dodo at the start of the level or at its checkpoint, with everything it can fall from repaired. */
function placeDodo(state: State, level: Level): void {
  const [x, y] = state.checkpoint ? level.checkpoint : level.start;
  Object.assign(state.dodo, { x, y, vx: 0, vy: 0, facing: 1, grounded: true, deck: STAND, belt: 0 });
  Object.assign(state.dodo, { coyote: 0, buffer: 0, glide: RULES.glide, gliding: false, thrown: false });
  state.crumbled = level.decks.map(() => 0);
  state.shield = false;
  state.payout = 0;
  state.chain = 0;
  for (const foe of state.foes) if (foe.kind === 'phish') foe.mode = 'wait';
}

const swing = (deck: Deck, tick: number) =>
  deck.move
    ? 0.5 - 0.5 * Math.cos(Math.PI * 2 * ((tick * STEP) / deck.move.seconds + (deck.move.phase ?? 0)))
    : 0;

/** Where a deck is at a step. Fractions of a step are fine, for drawing. */
export const deckX = (deck: Deck, tick: number) =>
  deck.move?.x ? deck.x + deck.move.x * swing(deck, tick) : deck.x;
export const deckY = (deck: Deck, tick: number) =>
  deck.move?.y ? deck.y + deck.move.y * swing(deck, tick) : deck.y;

/** Seconds until a beam switches, counted down from its current stretch of being on or off. */
export function laserAt(laser: Laser, tick: number): { on: boolean; left: number } {
  const period = laser.on + laser.off;
  const at = (tick * STEP + (laser.phase ?? 0) * period) % period;
  return at < laser.off ? { on: false, left: laser.off - at } : { on: true, left: period - at };
}

export function step(state: State, input: Controls): SuperEvent[] {
  const events: SuperEvent[] = [];
  const level = levelAt(state.level);
  state.tick++;
  moveFoes(state, level, events);
  if (state.phase !== 'run') {
    moveDodo(state, level, { x: 0, jumps: 0, held: false }, events);
    if (state.phase !== 'over') passTime(state, events);
    return events;
  }
  state.safe = Math.max(0, state.safe - 1);
  state.payout = Math.max(0, state.payout - 1);
  crumble(state, level, events);
  moveDodo(state, level, input, events);
  collect(state, level, events);
  if (touchDanger(state, level, events)) return events;
  if (state.dodo.x + DODO.half > level.box[0] - 1) bank(state, events);
  else runClock(state, events);
  return events;
}

/** The pause after losing a life or banking the payments. */
function passTime(state: State, events: SuperEvent[]): void {
  state.wait--;
  if (state.phase === 'bank' && state.wait === 26 && state.level + 1 < LEVELS.length)
    events.push({ type: 'leave' });
  if (state.wait > 0) return;
  if (state.phase === 'bank') {
    if (state.level + 1 >= LEVELS.length) {
      state.phase = 'over';
      state.won = true;
      state.score += state.lives * RULES.points.life;
      return;
    }
    enterLevel(state, state.level + 1);
    events.push({ type: 'level', level: state.level });
    return;
  }
  const level = levelAt(state.level);
  if (state.clock <= 0) state.clock = level.seconds / STEP;
  placeDodo(state, level);
  state.phase = 'run';
  state.safe = RULES.safe;
  events.push({ type: 'respawn' });
}

function runClock(state: State, events: SuperEvent[]): void {
  const before = secondsLeft(state);
  state.clock--;
  const left = secondsLeft(state);
  if (state.clock <= 0) lose(state, 'late', events);
  else if (left !== before) {
    if (left === RULES.hurry) events.push({ type: 'hurry' });
    if (left <= 10) events.push({ type: 'second', left });
  }
}

function lose(state: State, cause: LossCause, events: SuperEvent[]): void {
  const { dodo } = state;
  state.lives--;
  state.phase = state.lives > 0 ? 'hurt' : 'over';
  state.wait = RULES.hurt;
  state.payout = 0;
  dodo.gliding = false;
  if (cause !== 'fall') {
    dodo.vy = 8;
    dodo.vx = -dodo.facing * 4.5;
  }
  events.push({ type: 'lose', cause, lives: state.lives });
}

function bank(state: State, events: SuperEvent[]): void {
  const seconds = secondsLeft(state);
  const bonus = seconds * RULES.points.second;
  state.phase = 'bank';
  state.wait = RULES.bank;
  state.settled++;
  state.score += RULES.points.level + bonus;
  state.payout = 0;
  state.dodo.gliding = false;
  events.push({ type: 'bank', level: state.level, bonus, seconds });
}

function crumble(state: State, level: Level, events: SuperEvent[]): void {
  const { dodo, crumbled } = state;
  if (dodo.grounded && level.decks[dodo.deck]?.kind === 'slab' && !crumbled[dodo.deck]) {
    crumbled[dodo.deck] = 1;
    events.push({ type: 'crumble', deck: dodo.deck });
    return;
  }
  for (let i = 0; i < crumbled.length; i++) {
    const steps = crumbled[i];
    if (steps) crumbled[i] = steps >= RULES.regrow ? 0 : steps + 1;
  }
}

const beside = (x: number, left: number, width: number) =>
  x + DODO.half > left && x - DODO.half < left + width;

function moveDodo(state: State, level: Level, input: Controls, events: SuperEvent[]): void {
  const { dodo, tick } = state;
  if (dodo.grounded) ride(state, level);
  const speed = RULES.run * (state.payout > 0 ? RULES.payoutSpeed : 1);
  const slowing = input.x === 0 || input.x * dodo.vx < 0;
  const rate = (dodo.grounded ? (slowing ? RULES.brake : RULES.accel) : RULES.airAccel) * STEP;
  // Knocked back or banking: only the ground slows it.
  if (state.phase === 'run' || dodo.grounded) dodo.vx += clamp(input.x * speed - dodo.vx, -rate, rate);
  if (input.x !== 0) dodo.facing = input.x;
  moveAcross(dodo, level);

  dodo.buffer = input.jumps > 0 ? RULES.buffer : Math.max(0, dodo.buffer - 1);
  dodo.coyote = dodo.grounded ? RULES.coyote : Math.max(0, dodo.coyote - 1);
  if (dodo.buffer > 0 && dodo.coyote > 0) {
    dodo.vy = RULES.jump;
    dodo.grounded = false;
    dodo.thrown = false;
    dodo.deck = STAND;
    dodo.coyote = dodo.buffer = 0;
    events.push({ type: 'jump' });
  }
  fallOrGlide(state, level, input.held, events);

  const from = dodo.y;
  const { vy } = dodo;
  dodo.y += vy * STEP;
  const wasGrounded = dodo.grounded;
  dodo.grounded = false;
  if (vy > 0) {
    for (const { x, y, w, h } of level.blocks) {
      if (h === undefined || !beside(dodo.x, x, w)) continue;
      if (from + DODO.h > y - h + 0.01 || dodo.y + DODO.h <= y - h) continue;
      dodo.y = y - h - DODO.h;
      dodo.vy = 0;
    }
    return;
  }
  let top = -Infinity;
  let deck = STAND;
  let belt = 0;
  for (const { x, y, w, belt: carries } of level.blocks) {
    if (y <= top || dodo.y > y || from < y - 0.01 || !beside(dodo.x, x, w)) continue;
    top = y;
    belt = carries ?? 0;
  }
  for (const [i, it] of level.decks.entries()) {
    // One that sinks away in this step was still up at the last one.
    const y = deckY(it, tick);
    if (y <= top || dodo.y > y || from < Math.min(y, deckY(it, tick - 1)) - 0.01) continue;
    if ((state.crumbled[i] ?? 0) > RULES.crumble || !beside(dodo.x, deckX(it, tick), it.w)) continue;
    top = y;
    deck = i;
    belt = 0;
  }
  if (top === -Infinity) {
    dodo.deck = STAND;
    dodo.belt = 0;
    return;
  }
  dodo.y = top;
  if (level.decks[deck]?.kind === 'spring' && state.phase === 'run') {
    dodo.vy = RULES.spring;
    dodo.thrown = true;
    dodo.glide = RULES.glide;
    dodo.gliding = false;
    dodo.deck = STAND;
    state.chain = 0;
    events.push({ type: 'spring', x: dodo.x, y: top });
    return;
  }
  if (!wasGrounded && vy < -2) events.push({ type: 'land', speed: -vy });
  Object.assign(dodo, {
    vy: 0,
    grounded: true,
    deck,
    belt,
    glide: RULES.glide,
    gliding: false,
    thrown: false,
  });
  state.chain = 0;
}

/** Carried along by whatever is under the feet. */
function ride({ dodo, tick }: State, level: Level): void {
  const deck = level.decks[dodo.deck];
  if (deck?.move) {
    dodo.x += deckX(deck, tick) - deckX(deck, tick - 1);
    dodo.y = Math.max(deckY(deck, tick), deckY(deck, tick - 1));
  }
  dodo.x += dodo.belt * STEP;
}

function moveAcross(dodo: State['dodo'], level: Level): void {
  dodo.x += dodo.vx * STEP;
  for (const { x, y, w, h } of level.blocks) {
    if (dodo.y >= y - 0.01 || !beside(dodo.x, x, w)) continue;
    if (h !== undefined && dodo.y + DODO.h <= y - h + 0.01) continue;
    if (y - dodo.y < RULES.ledge && dodo.vy <= 0) {
      dodo.y = y;
      continue;
    }
    const left = dodo.x < x + w / 2;
    dodo.x = left ? x - DODO.half : x + w + DODO.half;
    if (left === dodo.vx > 0) dodo.vx = 0;
  }
}

function fallOrGlide(state: State, level: Level, held: boolean, events: SuperEvent[]): void {
  const { dodo } = state;
  const wasGliding = dodo.gliding;
  dodo.gliding = false;
  const airborne = !dodo.grounded && dodo.coyote === 0;
  const draft =
    held && airborne
      ? level.drafts.find(
          (d) =>
            Math.abs(dodo.x - d.x - d.w / 2) < d.w / 2 + 0.5 && dodo.y >= d.y - 0.5 && dodo.y < d.y + d.h,
        )
      : undefined;
  if (draft && dodo.vy <= RULES.draft) {
    if (!wasGliding) events.push({ type: 'glide' });
    if (dodo.glide < RULES.glide) events.push({ type: 'draft' });
    dodo.gliding = dodo.thrown = true;
    dodo.glide = RULES.glide;
    dodo.vy = Math.min(RULES.draft, dodo.vy + 46 * STEP);
    return;
  }
  if (dodo.vy > 0) {
    dodo.vy -= (held || dodo.thrown ? RULES.rise : RULES.cut) * STEP;
    return;
  }
  if (held && airborne && dodo.glide > 0) {
    if (!wasGliding) events.push({ type: 'glide' });
    dodo.gliding = true;
    dodo.glide--;
    const slower = dodo.vy < -RULES.glideFall;
    const change = slower ? RULES.glideCatch : -RULES.fall * 0.2;
    dodo.vy += change * STEP;
    dodo.vy = slower ? Math.min(-RULES.glideFall, dodo.vy) : Math.max(-RULES.glideFall, dodo.vy);
    return;
  }
  dodo.vy = Math.max(-RULES.maxFall, dodo.vy - RULES.fall * STEP);
}

function collect(state: State, level: Level, events: SuperEvent[]): void {
  const { dodo, taken, receipts, bubbles } = state;
  const { points } = RULES;
  const near = (x: number, y: number, reach: number) =>
    Math.abs(x - dodo.x) < reach && Math.abs(y - dodo.y - DODO.h / 2) < reach + 0.15;
  for (const [i, [x, y]] of level.coins.entries()) {
    if (taken[i] || !near(x, y, PICKUP)) continue;
    taken[i] = true;
    state.coins++;
    state.score += points.coin;
    events.push({ type: 'coin', x, y });
  }
  for (const [i, [x, y]] of level.receipts.entries()) {
    if (receipts[i] || !near(x, y, PICKUP)) continue;
    receipts[i] = true;
    state.filed++;
    state.score += points.receipt;
    events.push({ type: 'receipt', x, y, found: receipts.filter(Boolean).length });
  }
  for (const [i, { x, y, power }] of level.bubbles.entries()) {
    if (bubbles[i] || !near(x, y, 1)) continue;
    bubbles[i] = true;
    state.score += points.power;
    if (power === 'shield') state.shield = true;
    else state.payout = RULES.payout;
    events.push({ type: 'power', power, x, y });
  }
  const [x, y] = level.checkpoint;
  if (state.checkpoint || dodo.x < x || dodo.x > x + 6 || Math.abs(dodo.y - y) > 5) return;
  state.checkpoint = true;
  state.score += points.checkpoint;
  events.push({ type: 'checkpoint', x, y });
}

/** Returns true when a life was lost. */
function touchDanger(state: State, level: Level, events: SuperEvent[]): boolean {
  const { dodo } = state;
  if (dodo.y < level.bottom) {
    lose(state, 'fall', events);
    return true;
  }
  // Read once, because the first bop already sends the dodo up again.
  const falling = dodo.vy < 0 && !dodo.grounded;
  let hit = false;
  for (const foe of state.foes) {
    const { half, h } = FOE_SIZE[foe.kind];
    if (foe.out || Math.abs(foe.x - dodo.x) > half + DODO.half - 0.04) continue;
    if (dodo.y > foe.y + h || dodo.y + DODO.h - 0.12 < foe.y) continue;
    if (state.payout > 0) {
      knock(state, foe, false, events);
      continue;
    }
    if (foe.kind !== 'parcel' && falling && dodo.y > foe.y + h * 0.3) {
      knock(state, foe, true, events);
      Object.assign(dodo, { vy: RULES.bop, thrown: true, glide: RULES.glide, gliding: false });
      continue;
    }
    hit = true;
  }
  hit ||= level.lasers.some(
    (laser) =>
      Math.abs(laser.x - dodo.x) < DODO.half + 0.02 &&
      dodo.y < laser.y + laser.h &&
      dodo.y + DODO.h > laser.y &&
      laserAt(laser, state.tick).on,
  );
  if (!hit || state.safe > 0 || state.payout > 0) return false;
  if (!state.shield) {
    lose(state, 'hit', events);
    return true;
  }
  state.shield = false;
  state.safe = RULES.safe;
  dodo.vy = 7;
  dodo.vx = -dodo.facing * 5;
  dodo.grounded = false;
  dodo.thrown = true;
  events.push({ type: 'shieldLost' });
  return false;
}

function knock(state: State, foe: Foe, bopped: boolean, events: SuperEvent[]): void {
  foe.out = true;
  state.chain = Math.min(RULES.maxChain, state.chain + 1);
  const points = RULES.points.foe * state.chain;
  state.score += points;
  events.push({ type: 'knock', kind: foe.kind, x: foe.x, y: foe.y, points, bopped });
}

function moveFoes(state: State, level: Level, events: SuperEvent[]): void {
  const seconds = state.tick * STEP;
  for (const [i, foe] of state.foes.entries()) {
    const plan = level.foes[i];
    if (!plan || foe.out) continue;
    if (foe.kind === 'phish') {
      moveFish(state, foe, plan.x, plan.y, events);
      continue;
    }
    if (foe.kind === 'bot') {
      const at = ((seconds * 1.7) / plan.reach + foe.phase * 2) % 2;
      foe.x = plan.x + plan.reach * (at < 1 ? at : 2 - at);
      foe.facing = at < 1 ? 1 : -1;
      continue;
    }
    // A parcel rests at either end before it is sent back.
    const at = (seconds / (1.4 + plan.reach * 0.36) + foe.phase) % 1;
    const t = clamp((at < 0.5 ? at * 2 : 2 - at * 2) * 1.35 - 0.175, 0, 1);
    foe.x = plan.x + plan.reach * t * t * (3 - 2 * t);
    foe.facing = at < 0.5 ? 1 : -1;
  }
}

const AIM = 34;
const DIVE = 78;
const RETURN = 70;

/** Waits in the air, takes aim when the dodo comes by, swoops through where it is heading, and flies home. */
function moveFish({ dodo, phase, tick }: State, foe: Foe, x: number, y: number, events: SuperEvent[]): void {
  foe.steps++;
  if (foe.mode === 'wait') {
    foe.x = x + Math.sin(tick * 0.02 + foe.phase * 6) * 0.15;
    foe.y = y + Math.sin(tick * 0.045 + foe.phase * 6) * 0.2;
    foe.facing = dodo.x < x ? -1 : 1;
    const ahead = x - dodo.x;
    if (phase !== 'run' || foe.steps < 40 || ahead > 6.5 || ahead < -2.5 || dodo.y > y - 1 || dodo.y < y - 9)
      return;
    Object.assign(foe, { mode: 'aim', steps: 0 });
    events.push({ type: 'aim', x: foe.x, y: foe.y });
  } else if (foe.mode === 'aim') {
    if (foe.steps < AIM) return;
    const lead = dodo.x + dodo.vx * 0.5;
    Object.assign(foe, { mode: 'dive', steps: 0, tx: clamp(lead - x, -5, 5), ty: dodo.y + 0.35 });
    foe.facing = foe.tx < 0 ? -1 : 1;
  } else if (foe.mode === 'dive') {
    const t = foe.steps / DIVE;
    foe.x = x + foe.tx * 2 * t;
    foe.y = y + (foe.ty - y) * Math.sin(Math.PI * t);
    if (foe.steps >= DIVE) Object.assign(foe, { mode: 'back', steps: 0, facing: -foe.facing });
  } else {
    const t = foe.steps / RETURN;
    foe.x = x + foe.tx * 2 * (1 - t * t * (3 - 2 * t));
    foe.y = y + Math.sin(Math.PI * t) * 0.6;
    if (foe.steps >= RETURN) Object.assign(foe, { mode: 'wait', steps: 0 });
  }
}
