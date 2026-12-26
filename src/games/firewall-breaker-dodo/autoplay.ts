import { clamp } from '../../engine/math.ts';
import { type Ball, ballSpeed, COURT, type Controls, type Drop, RULES, type State, step } from './sim.ts';

const LANE = RULES.paddleY - RULES.ballR;
/** Hitting further out than this risks missing the ball altogether. */
const SAFE_OFFSET = 0.8;
/** Court units a hand moves in one step at most. */
const HAND = 0.3;

interface Landing {
  x: number;
  /** Seconds from now. */
  in: number;
}

/** Folds a straight path back into the court at the side walls. */
function bounceX(x: number): number {
  const span = COURT.w - RULES.ballR * 2;
  const t = (((x - RULES.ballR) % (span * 2)) + span * 2) % (span * 2);
  return RULES.ballR + (t < span ? t : span * 2 - t);
}

function landingOf(ball: Ball, pace: number): Landing | null {
  if (ball.vy <= 0 || ball.y > LANE + RULES.paddleH) return null;
  const time = (LANE - ball.y) / ball.vy;
  return { x: bounceX(ball.x + ball.vx * time), in: Math.max(0, time / pace) };
}

/** Where the next ball comes down, or null while every ball is on its way up. */
export function nextLanding(state: State): Landing | null {
  const pace = state.slow > 0 ? RULES.slow : 1;
  let next: Landing | null = null;
  for (const ball of state.balls) {
    const landing = landingOf(ball, pace);
    if (landing && (!next || landing.in < next.in)) next = landing;
  }
  return next;
}

/** Points a ball leaving the paddle at `x` would earn before it comes back down, by the real rules. */
function tryShot(state: State, x: number, offset: number): number {
  const trial = structuredClone(state);
  const speed = ballSpeed(state.level);
  const vx = offset * speed * RULES.english;
  trial.balls = [{ id: 0, x, y: LANE - 0.01, vx, vy: -Math.sqrt(speed * speed - vx * vx) }];
  trial.drops = [];
  for (let i = 0; i < 300; i++) {
    const events = step(trial, { move: 0, aim: null });
    if (events.some((e) => e.type === 'paddle' || e.type === 'miss' || e.type === 'clear')) break;
  }
  const hits = trial.bricks.reduce((sum, brick) => sum - brick.hp - brick.shield, 0);
  const before = state.bricks.reduce((sum, brick) => sum - brick.hp - brick.shield, 0);
  return trial.score - state.score + (hits - before) * 5;
}

/** Part of the half paddle, -1 to 1, to take a ball on that lands at `x`. */
function bestShot(state: State, x: number): number {
  const tries = state.bricks.length < 8 ? 33 : 13;
  // When no shot scores, any change of angle will do, as long as it is not the same one every time.
  let best = (((state.tick * 7) % 13) / 6 - 1) * SAFE_OFFSET;
  let most = 0;
  for (let i = 0; i < tries; i++) {
    const offset = ((i / (tries - 1)) * 2 - 1) * SAFE_OFFSET;
    const points = tryShot(state, x, offset);
    if (points <= most) continue;
    most = points;
    best = offset;
  }
  return best;
}

/** A good player. Returns the court x it wants the middle of the paddle at. */
export function createPlayer(): (state: State) => number {
  let shot = { x: -1, offset: 0 };
  return (state) => {
    const half = state.paddle.w / 2;
    const landing = nextLanding(state);
    const drop = state.drops
      .filter((d) => d.y < RULES.paddleY)
      .reduce<Drop | null>((low, d) => (!low || d.y > low.y ? d : low), null);
    if (!landing) {
      shot = { x: -1, offset: 0 };
      // Nothing to hit yet: fetch a power-up, or drift under the ball.
      const ball = state.balls[0];
      return drop?.x ?? (ball ? (ball.x * 2 + COURT.w / 2) / 3 : COURT.w / 2);
    }
    if (drop) {
      const early = (RULES.paddleY - drop.y) / RULES.dropSpeed < landing.in - 0.45;
      const reach = half * SAFE_OFFSET;
      return early ? drop.x : clamp(drop.x, landing.x - reach, landing.x + reach);
    }
    if (Math.abs(landing.x - shot.x) > 0.05) shot = { x: landing.x, offset: bestShot(state, landing.x) };
    return landing.x - shot.offset * half;
  };
}

/** The same player with a hand's speed limit, for the scene behind the start menu. */
export function createAutoplay(): (state: State) => Controls {
  const play = createPlayer();
  return (state) => {
    const { x } = state.paddle;
    return { move: 0, aim: x + clamp(play(state) - x, -HAND, HAND) };
  };
}
