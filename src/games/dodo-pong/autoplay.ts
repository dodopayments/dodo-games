import { STEP } from '../../engine/loop.ts';
import { clamp } from '../../engine/math.ts';
import {
  BALL_R,
  type Ball,
  ballSpeed,
  COURT_W,
  type Controls,
  LEVELS,
  MERCHANT_Y,
  PICKUP_R,
  type Pickup,
  PROCESSOR_Y,
  RULES,
  type State,
} from './sim.ts';

/** Fastest the paddle is swept across, in court heights per second. */
const HAND_SPEED = 0.75;
/** Returns to choose from: where on the paddle the ball is met, -1 left edge to 1 right edge. */
const RETURNS = [-0.84, -0.62, -0.36, 0, 0.36, 0.62, 0.84];

/** Follows a ball to a line across the court, walls and curve included. */
function follow(ball: Ball, line: number, pickup: Pickup | null = null) {
  let { x, y, vx } = ball;
  let seconds = 0;
  let collects = false;
  while ((line - y) * ball.vy > 0 && seconds < 6) {
    vx += ball.curve * STEP;
    x += vx * STEP;
    y += ball.vy * STEP;
    if (x < BALL_R) vx = Math.abs(vx);
    if (x > COURT_W - BALL_R) vx = -Math.abs(vx);
    x = clamp(x, BALL_R, COURT_W - BALL_R);
    seconds += STEP;
    if (pickup && Math.hypot(x - pickup.x, y - pickup.y) < PICKUP_R) collects = true;
  }
  return { x, seconds, collects };
}

/**
 * Goes for a pickup when a return can reach it, otherwise for the return that leaves the processor furthest
 * to run. Early in a rally it settles for a lesser one, which keeps the ball moving around the table instead
 * of ending every point at once.
 */
function placement(state: State, x: number): number {
  const { ai, rally, pickup } = state;
  const speed = ballSpeed(rally);
  const middle = ai.x + ai.w / 2;
  const reach = LEVELS[state.level].speed * COURT_W;
  const ranked = RETURNS.map((spot) => {
    const vx = spot * speed * RULES.edgeAngle;
    const ball = { id: 0, x, y: MERCHANT_Y, vx, vy: -Math.sqrt(speed * speed - vx * vx), curve: 0 };
    const path = follow(ball, PROCESSOR_Y, pickup);
    return { spot, gap: Math.abs(path.x - middle) - reach * path.seconds, collects: path.collects };
  }).sort((a, b) => b.gap - a.gap);
  const patience = Math.max(0, 3 - Math.floor(rally / 2));
  return (ranked.find((r) => r.collects) ?? ranked[patience])?.spot ?? 0;
}

/** Reads the next ball to arrive, meets it with a chosen part of the paddle, and drifts home in between. */
export function autoplay(state: State): Controls {
  const { player } = state;
  const middle = player.x + player.w / 2;
  let target = COURT_W / 2;
  let soonest = Infinity;
  for (const ball of state.balls) {
    if (ball.vy <= 0 || ball.y > MERCHANT_Y) continue;
    const { x, seconds } = follow(ball, MERCHANT_Y - BALL_R);
    if (seconds >= soonest) continue;
    soonest = seconds;
    target = x - (placement(state, x) * player.w) / 2;
  }
  const hurry = soonest === Infinity ? 0.4 : 1;
  const stride = (HAND_SPEED * hurry) / RULES.pointerRate;
  return { axis: 0, aim: middle + clamp(target - middle, -stride, stride) };
}
