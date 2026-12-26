import { STEP } from '../../engine/loop.ts';
import { clamp } from '../../engine/math.ts';
import { chance, createRng, pick, type Rng, random, range } from '../../engine/rng.ts';

/**
 * The court is 1 high and `COURT_W` wide, the unit every speed below is given in. x runs to the merchant's
 * right, y runs from the processor's end (0) to the merchant's end (1).
 */
export const COURT_W = 0.68;

export const RULES = {
  winScore: 11,
  winBy: 2,
  ballSpeed: 0.62,
  /** Extra speed at the top of the ramp, as a share of `ballSpeed`. */
  rallySpeed: 1.35,
  /** Hits until the ramp is at its top. */
  rallyRamp: 18,
  /** Share of the ball's speed that goes sideways off the very edge of a paddle. */
  edgeAngle: 0.85,
  serveAngle: 0.35,
  serveSeconds: 1,
  serveBeat: 0.3,
  keySpeed: 1.35 * COURT_W,
  /** How quickly the paddle closes in on the pointer, per second. */
  pointerRate: 18,
  slowMotion: 0.5,
  settledPerHit: 100,
  powerUpSeconds: 8.5,
  extend: 1.7,
  /** Sideways pull of Smart Routing. */
  curve: 0.15,
  splitAngle: 0.5,
} as const;

export const BALL_R = 0.018 * COURT_W;
export const PADDLE_W = 0.22 * COURT_W;
export const PADDLE_H = 0.022;
export const PICKUP_R = 0.05 * COURT_W;
/** The edge of each paddle that meets the ball. */
export const MERCHANT_Y = 0.95;
export const PROCESSOR_Y = 0.05;

/** The processor's skill. Rates are chances per step, `error` and `speed` are in court widths. */
export const LEVELS = {
  starter: { label: 'Starter', react: 0.06, accuracy: 0.55, error: 0.34, speed: 0.42, predict: 0.15 },
  growth: { label: 'Growth', react: 0.14, accuracy: 0.74, error: 0.2, speed: 0.62, predict: 0.45 },
  enterprise: { label: 'Enterprise', react: 0.34, accuracy: 0.93, error: 0.07, speed: 0.92, predict: 0.9 },
} as const;

export type Level = keyof typeof LEVELS;
export type Side = 'player' | 'ai';
export type PowerUp = 'multiball' | 'extend' | 'curve';
const POWER_UPS: readonly PowerUp[] = ['multiball', 'extend', 'curve'];

export interface Ball {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Sideways pull while Smart Routing is on. */
  curve: number;
}

export interface Paddle {
  /** Left edge. */
  x: number;
  w: number;
  score: number;
}

export interface Pickup {
  id: number;
  kind: PowerUp;
  x: number;
  y: number;
}

export interface State {
  tick: number;
  rng: Rng;
  level: Level;
  phase: 'serve' | 'rally' | 'over';
  player: Paddle;
  /** `aim` is where the processor wants the middle of its paddle. */
  ai: Paddle & { aim: number };
  balls: Ball[];
  rally: number;
  bestRally: number;
  settled: number;
  timescale: number;
  serveTime: number;
  /** Number on the serve countdown: 3, 2, 1. */
  serveCount: number;
  pickup: Pickup | null;
  /** Seconds of open play until the next pickup. */
  pickupIn: number;
  active: { kind: PowerUp; left: number } | null;
  nextId: number;
}

export interface Controls {
  /** -1, 0 or 1 from the keys. */
  axis: number;
  /** Where a pointer wants the middle of the paddle, or null when nothing is steering. */
  aim: number | null;
}

export type PongEvent =
  | { type: 'tick' }
  | { type: 'serve' }
  | { type: 'hit'; side: Side; x: number; y: number }
  | { type: 'wall'; x: number; y: number; vy: number }
  | { type: 'powerUp'; kind: PowerUp; x: number; y: number }
  /** A ball left the table past the side that did not return it. */
  | { type: 'out'; past: Side; x: number; y: number; vx: number; vy: number }
  | { type: 'point'; side: Side }
  | { type: 'over'; winner: Side };

export function createState(seed: number, level: Level): State {
  const rng = createRng(seed);
  const x = (COURT_W - PADDLE_W) / 2;
  const state: State = {
    tick: 0,
    rng,
    level,
    phase: 'serve',
    player: { x, w: PADDLE_W, score: 0 },
    ai: { x, w: PADDLE_W, score: 0, aim: COURT_W / 2 },
    balls: [],
    rally: 0,
    bestRally: 0,
    settled: 0,
    timescale: 1,
    serveTime: 0,
    serveCount: 3,
    pickup: null,
    pickupIn: range(rng, 5, 8),
    active: null,
    nextId: 1,
  };
  setUpServe(state);
  return state;
}

export const multiplier = (rally: number) => 1 + Math.floor(rally / 4);

export const ballSpeed = (rally: number) =>
  RULES.ballSpeed * (1 + clamp(rally / RULES.rallyRamp, 0, 1) * RULES.rallySpeed);

/** One more point could end the match. */
export function isMatchPoint({ player, ai }: State): boolean {
  return (
    Math.max(player.score, ai.score) >= RULES.winScore - 1 &&
    Math.abs(player.score - ai.score) >= RULES.winBy - 1
  );
}

export function step(state: State, input: Controls): PongEvent[] {
  const events: PongEvent[] = [];
  state.tick++;
  if (state.phase === 'over') return events;
  const pace = state.phase === 'rally' && isMatchPoint(state) ? RULES.slowMotion : 1;
  state.timescale += (pace - state.timescale) * Math.min(1, STEP * 8);
  const slowed = STEP * state.timescale;

  movePlayer(state, input);
  moveProcessor(state, slowed);
  runPowerUps(state);
  if (state.phase === 'serve') countDown(state, events);
  else moveBalls(state, slowed, events);
  return events;
}

function movePlayer({ player }: State, { axis, aim }: Controls): void {
  player.x += axis * RULES.keySpeed * STEP;
  if (aim !== null) {
    const target = clamp(aim, 0, COURT_W) - player.w / 2;
    player.x += (target - player.x) * Math.min(1, STEP * RULES.pointerRate);
  }
  player.x = clamp(player.x, 0, COURT_W - player.w);
}

/** Folds a position beyond the side walls back into the court, the way a bouncing ball would travel. */
function reflect(x: number): number {
  const span = 2 * COURT_W;
  const folded = ((x % span) + span) % span;
  return folded > COURT_W ? span - folded : folded;
}

/** Draws its random numbers every step, so skill depends on running at 60 steps per second. */
function moveProcessor({ ai, balls, level, rng }: State, dt: number): void {
  const skill = LEVELS[level];
  let target = balls[0];
  let nearest = Infinity;
  for (const ball of balls) {
    if (ball.vy >= 0 || ball.y >= nearest) continue;
    nearest = ball.y;
    target = ball;
  }
  if (target && chance(rng, skill.react)) {
    let x = target.x;
    if (chance(rng, skill.predict) && target.vy < 0) {
      x = reflect(target.x + (target.vx * target.y) / Math.max(1 / 800, -target.vy));
    }
    ai.aim = x + (chance(rng, skill.accuracy) ? 0 : (random(rng) - 0.5) * COURT_W * skill.error);
  }
  const reach = skill.speed * COURT_W * dt;
  ai.x += clamp(ai.aim - (ai.x + ai.w / 2), -reach, reach);
  ai.x = clamp(ai.x, 0, COURT_W - ai.w);
}

function runPowerUps(state: State): void {
  const { active, rng } = state;
  if (active) {
    active.left -= STEP;
    if (active.left <= 0) endPowerUp(state);
  }
  if (state.active || state.pickup || state.phase !== 'rally') return;
  state.pickupIn -= STEP;
  if (state.pickupIn > 0) return;
  state.pickupIn = range(rng, 7, 11);
  state.pickup = {
    id: state.nextId++,
    kind: pick(rng, POWER_UPS),
    x: range(rng, COURT_W * 0.25, COURT_W * 0.75),
    y: 0.5 + range(rng, -0.08, 0.08),
  };
}

function endPowerUp(state: State): void {
  state.active = null;
  state.player.w = PADDLE_W;
  for (const ball of state.balls) ball.curve = 0;
}

function setUpServe(state: State): void {
  state.balls = [{ id: state.nextId++, x: COURT_W / 2, y: 0.5, vx: 0, vy: 0, curve: 0 }];
  state.phase = 'serve';
  state.serveCount = 3;
  state.serveTime = 0;
}

function countDown(state: State, events: PongEvent[]): void {
  state.serveTime += STEP;
  const count = 3 - Math.floor(state.serveTime / RULES.serveBeat);
  if (count !== state.serveCount && count >= 1) {
    state.serveCount = count;
    events.push({ type: 'tick' });
  }
  if (state.serveTime < RULES.serveSeconds) return;
  const angle = range(state.rng, -RULES.serveAngle, RULES.serveAngle);
  const direction = chance(state.rng, 0.5) ? 1 : -1;
  for (const ball of state.balls) {
    ball.vx = Math.sin(angle) * RULES.ballSpeed;
    ball.vy = direction * Math.cos(angle) * RULES.ballSpeed;
  }
  state.phase = 'rally';
  events.push({ type: 'serve' });
}

function moveBalls(state: State, dt: number, events: PongEvent[]): void {
  const { balls } = state;
  for (let i = balls.length - 1; i >= 0; i--) {
    const ball = balls[i];
    if (!ball) continue;
    ball.vx += ball.curve * dt;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    if (ball.x < BALL_R || ball.x > COURT_W - BALL_R) {
      const left = ball.x < BALL_R;
      ball.x = left ? BALL_R : COURT_W - BALL_R;
      ball.vx = left ? Math.abs(ball.vx) : -Math.abs(ball.vx);
      events.push({ type: 'wall', x: ball.x, y: ball.y, vy: ball.vy });
    }
    hitPaddle(state, ball, 'player', events);
    hitPaddle(state, ball, 'ai', events);
    collect(state, ball, events);
    if (ball.y + BALL_R < 0) leave(state, i, 'ai', events);
    else if (ball.y - BALL_R > 1) leave(state, i, 'player', events);
    if (state.phase !== 'rally') return;
  }
}

function hitPaddle(state: State, ball: Ball, side: Side, events: PongEvent[]): void {
  const mine = side === 'player';
  if (mine ? ball.vy <= 0 : ball.vy >= 0) return;
  const paddle = state[side];
  const top = mine ? MERCHANT_Y : PROCESSOR_Y - PADDLE_H;
  if (ball.y + BALL_R < top || ball.y - BALL_R > top + PADDLE_H) return;
  if (ball.x < paddle.x - BALL_R || ball.x > paddle.x + paddle.w + BALL_R) return;

  const speed = ballSpeed(state.rally);
  const offset = clamp((ball.x - (paddle.x + paddle.w / 2)) / (paddle.w / 2), -1, 1);
  ball.vx = offset * speed * RULES.edgeAngle;
  const vy = Math.sqrt(speed * speed - ball.vx * ball.vx);
  ball.vy = mine ? -vy : vy;
  ball.y = mine ? MERCHANT_Y - BALL_R : PROCESSOR_Y + BALL_R;
  state.rally++;
  state.bestRally = Math.max(state.bestRally, state.rally);
  state.settled += RULES.settledPerHit * multiplier(state.rally);
  events.push({ type: 'hit', side, x: ball.x, y: ball.y });
}

function collect(state: State, ball: Ball, events: PongEvent[]): void {
  const { pickup, balls, player, rng } = state;
  if (!pickup || Math.hypot(ball.x - pickup.x, ball.y - pickup.y) > PICKUP_R + BALL_R) return;
  const { kind, x, y } = pickup;
  state.pickup = null;
  state.active = { kind, left: RULES.powerUpSeconds };
  events.push({ type: 'powerUp', kind, x, y });
  if (kind === 'extend') {
    player.w = PADDLE_W * RULES.extend;
    player.x = clamp(player.x, 0, COURT_W - player.w);
  } else if (kind === 'curve') {
    for (const each of balls) each.curve = chance(rng, 0.5) ? RULES.curve : -RULES.curve;
  } else {
    const source = balls[0] ?? ball;
    const speed = ballSpeed(state.rally);
    for (const angle of [-RULES.splitAngle, RULES.splitAngle]) {
      balls.push({
        id: state.nextId++,
        x: source.x,
        y: source.y,
        vx: Math.sin(angle) * speed,
        vy: -Math.cos(angle) * speed,
        curve: 0,
      });
    }
  }
}

/** With several balls in play the point is only settled when the last one leaves. */
function leave(state: State, index: number, past: Side, events: PongEvent[]): void {
  const { player, ai, balls } = state;
  const [ball] = balls.splice(index, 1);
  if (ball) events.push({ type: 'out', past, x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy });
  if (balls.length > 0) return;

  const side = past === 'ai' ? 'player' : 'ai';
  state[side].score++;
  state.rally = 0;
  endPowerUp(state);
  events.push({ type: 'point', side });
  const high = Math.max(player.score, ai.score);
  if (high >= RULES.winScore && Math.abs(player.score - ai.score) >= RULES.winBy) {
    state.phase = 'over';
    state.timescale = 1;
    events.push({ type: 'over', winner: side });
    return;
  }
  setUpServe(state);
}
