import { STEP } from '../../engine/loop.ts';
import { createRng, int, type Rng, random } from '../../engine/rng.ts';

/** In the order of the payment buttons. The last one joins once its rail unlocks. */
export const PAYMENTS = ['card', 'crypto', 'qr', 'upi'] as const;
export type Payment = (typeof PAYMENTS)[number];

export const RULES = {
  points: 12,
  vip: 3,
  /** Every this many correct answers in a row settles the whole queue. */
  settleCombo: 10,
  settlePoints: 24,
  lives: 3,
  queue: 5,
  /** Wrong answers before a customer gives up, and the patience each one costs. */
  misses: 3,
  missDrain: 0.34,
  /** Seconds of patience at opening time. */
  regularLife: 8,
  vipLife: 4.5,
  spawnMax: 1700,
  spawnMin: 650,
  spawnStep: 230,
  /** The first customer is already waiting, and the clock for the second has a head start. */
  spawnHeadStart: 600,
  stageMs: 22_000,
  maxStage: 4,
  /** Patience runs out this much faster with every stage. */
  stageDecay: 0.16,
  vipChance: 0.08,
  vipChanceStep: 0.03,
  vipChanceMax: 0.24,
  upiMs: 30_000,
  crowded: 4,
  crowdedMs: 900,
  /** Seconds a customer who has left the queue stays in the shop, for show. */
  walkOut: 2.6,
} as const;

export interface Customer {
  id: number;
  pays: Payment;
  vip: boolean;
  /** 1 on arrival, gone at 0. */
  patience: number;
  misses: number;
}

/** On the way out. No longer part of the game. */
export interface Leaver extends Customer {
  mood: 'served' | 'settled' | 'lost';
  seconds: number;
}

export interface State {
  tick: number;
  rng: Rng;
  phase: 'open' | 'closed';
  score: number;
  combo: number;
  bestCombo: number;
  served: number;
  lives: number;
  /** 0 to `maxStage`, one every 22 seconds. */
  stage: number;
  upi: boolean;
  /** Times are in milliseconds since opening. */
  lastSpawn: number;
  lastCrowded: number;
  nextId: number;
  /** The two rolls that decide who comes in next. The odds they are held against are those of the moment they do. */
  next: { pays: number; vip: number };
  queue: Customer[];
  leaving: Leaver[];
}

export type RushEvent =
  | { type: 'arrive'; id: number; vip: boolean }
  | { type: 'serve'; id: number; vip: boolean; points: number }
  | { type: 'decline'; id: number }
  | { type: 'lose'; id: number }
  | { type: 'settle'; ids: number[]; points: number }
  | { type: 'upi' }
  | { type: 'stage'; stage: number }
  | { type: 'crowded' }
  | { type: 'closed' };

export const elapsedMs = (state: State) => (state.tick * 1000) / 60;
export const activePayments = (state: State) => (state.upi ? 4 : 3);
export const multiplier = (combo: number) => (combo >= 8 ? 3 : combo >= 4 ? 2 : 1);
export const spawnEvery = (stage: number) =>
  Math.max(RULES.spawnMin, RULES.spawnMax - stage * RULES.spawnStep);
export const vipChance = (stage: number) =>
  Math.min(RULES.vipChanceMax, RULES.vipChance + stage * RULES.vipChanceStep);
/** Patience a waiting customer loses per second. */
export const patienceDrain = (vip: boolean, stage: number) =>
  (1 + stage * RULES.stageDecay) / (vip ? RULES.vipLife : RULES.regularLife);
/** How far the next Instant Settlement is charged, 0 to 10. It shows full while the combo sits on a ten. */
export const charge = (combo: number) =>
  combo > 0 && combo % RULES.settleCombo === 0 ? RULES.settleCombo : combo % RULES.settleCombo;

const stageAt = (ms: number) => Math.min(RULES.maxStage, Math.floor(ms / RULES.stageMs));
/** Milliseconds until the next customer joins, if there is room. */
export const nextArrival = (state: State) => state.lastSpawn + spawnEvery(state.stage) - elapsedMs(state);
/** A VIP can be told from afar, their payment cannot. The odds are those of the stage they will join in. */
export const nextIsVip = (state: State) =>
  state.next.vip < vipChance(stageAt(elapsedMs(state) + Math.max(0, nextArrival(state))));

const roll = (rng: Rng) => ({ pays: random(rng), vip: random(rng) });

export function createState(seed: number): State {
  const rng = createRng(seed);
  const first = PAYMENTS[int(rng, 3)] ?? 'card';
  return {
    tick: 0,
    rng,
    phase: 'open',
    score: 0,
    combo: 0,
    bestCombo: 0,
    served: 0,
    lives: RULES.lives,
    stage: 0,
    upi: false,
    lastSpawn: -RULES.spawnHeadStart,
    lastCrowded: 0,
    nextId: 2,
    next: roll(rng),
    queue: [{ id: 1, pays: first, vip: false, patience: 1, misses: 0 }],
    leaving: [],
  };
}

/** `answers` are the payment buttons pressed since the last step, in order. */
export function step(state: State, answers: Payment[]): RushEvent[] {
  const events: RushEvent[] = [];
  state.tick++;
  for (const leaver of state.leaving) leaver.seconds += STEP;
  state.leaving = state.leaving.filter((leaver) => leaver.seconds < RULES.walkOut);
  for (const pays of answers) {
    if (state.phase === 'open') answer(state, pays, events);
  }
  if (state.phase === 'open') runClock(state, events);
  if (state.phase === 'open') drainPatience(state, events);
  if (state.phase === 'open') warnCrowded(state, events);
  return events;
}

function answer(state: State, pays: Payment, events: RushEvent[]): void {
  const front = state.queue[0];
  if (!front || (pays === 'upi' && !state.upi)) return;
  if (front.pays === pays) serve(state, front, events);
  else decline(state, front, events);
}

function leave(state: State, customers: Customer[], mood: Leaver['mood']): void {
  state.queue = state.queue.filter((customer) => !customers.includes(customer));
  for (const customer of customers) state.leaving.push({ ...customer, mood, seconds: 0 });
}

function serve(state: State, customer: Customer, events: RushEvent[]): void {
  leave(state, [customer], 'served');
  state.combo++;
  state.bestCombo = Math.max(state.bestCombo, state.combo);
  const points = RULES.points * multiplier(state.combo) * (customer.vip ? RULES.vip : 1);
  state.score += points;
  state.served++;
  events.push({ type: 'serve', id: customer.id, vip: customer.vip, points });
  if (state.combo % RULES.settleCombo === 0) settle(state, events);
}

/** Instant Settlement: everyone still waiting is paid for at once. The combo carries on. */
function settle(state: State, events: RushEvent[]): void {
  const ids = state.queue.map((customer) => customer.id);
  const points = state.queue.reduce((sum, c) => sum + RULES.settlePoints * (c.vip ? RULES.vip : 1), 0);
  leave(state, state.queue, 'settled');
  state.score += points;
  state.served += ids.length;
  events.push({ type: 'settle', ids, points });
}

function decline(state: State, customer: Customer, events: RushEvent[]): void {
  state.combo = 0;
  customer.misses++;
  customer.patience -= RULES.missDrain;
  events.push({ type: 'decline', id: customer.id });
  if (customer.misses >= RULES.misses || customer.patience <= 0) lose(state, customer, events);
}

function lose(state: State, customer: Customer, events: RushEvent[]): void {
  leave(state, [customer], 'lost');
  state.combo = 0;
  state.lives--;
  events.push({ type: 'lose', id: customer.id });
  if (state.lives > 0) return;
  state.phase = 'closed';
  leave(state, state.queue, 'lost');
  events.push({ type: 'closed' });
}

function runClock(state: State, events: RushEvent[]): void {
  const now = elapsedMs(state);
  const stage = stageAt(now);
  if (stage !== state.stage) {
    state.stage = stage;
    events.push({ type: 'stage', stage });
  }
  if (!state.upi && now >= RULES.upiMs) {
    state.upi = true;
    events.push({ type: 'upi' });
  }
  if (nextArrival(state) > 0 || state.queue.length >= RULES.queue) return;
  const pays = PAYMENTS[Math.floor(state.next.pays * activePayments(state))] ?? 'card';
  const vip = nextIsVip(state);
  const id = state.nextId++;
  state.lastSpawn = now;
  state.next = roll(state.rng);
  state.queue.push({ id, pays, vip, patience: 1, misses: 0 });
  events.push({ type: 'arrive', id, vip });
}

/** Everyone in the queue loses patience, not only the customer at the counter. */
function drainPatience(state: State, events: RushEvent[]): void {
  for (const customer of state.queue) customer.patience -= patienceDrain(customer.vip, state.stage) * STEP;
  for (const customer of state.queue.filter((c) => c.patience <= 0)) {
    if (state.phase === 'open') lose(state, customer, events);
  }
}

function warnCrowded(state: State, events: RushEvent[]): void {
  const now = elapsedMs(state);
  if (state.queue.length < RULES.crowded || now - state.lastCrowded <= RULES.crowdedMs) return;
  state.lastCrowded = now;
  events.push({ type: 'crowded' });
}
