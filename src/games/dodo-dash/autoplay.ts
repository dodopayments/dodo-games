import { STEP } from '../../engine/loop.ts';
import { type Controls, DODO_H, DODO_W, type State, step } from './sim.ts';

type Plan = Controls;

const PLANS: Plan[] = [
  { jumps: 0, jumpHeld: false, duck: false },
  { jumps: 0, jumpHeld: false, duck: true },
  { jumps: 1, jumpHeld: true, duck: false },
  { jumps: 1, jumpHeld: false, duck: false },
];

/** Seconds a plan survives if it is held, with the last part played by simply landing. */
function survives(state: State, plan: Plan, hold: number, horizon: number): number {
  const trial = structuredClone(state);
  for (let t = 0; t < horizon; t += STEP) {
    const early = t < hold;
    step(trial, {
      jumps: t === 0 ? plan.jumps : 0,
      jumpHeld: early && plan.jumpHeld,
      duck: early && plan.duck,
    });
    if (trial.phase === 'crashed') return t;
  }
  return horizon;
}

/** Looks a second ahead with the real rules and picks the calmest input that survives. */
export function autoplay(state: State): Controls {
  const { dodo } = state;
  const reach = state.speed * state.field.w * 1.1;
  const near = state.obstacles.some((o) => o.x + o.w > dodo.x && o.x < dodo.x + DODO_W + reach);
  const idle: Controls = { jumps: 0, jumpHeld: false, duck: false };
  if (!near) return idle;
  if (!dodo.grounded) {
    const options: Controls[] = [idle, { ...idle, jumpHeld: true }, { ...idle, duck: true }];
    // Coming down quickly leaves more time for the next obstacle.
    const ranked = dodo.vy < 0 && dodo.y > DODO_H ? [options[2], options[0], options[1]] : options;
    return best(state, ranked as Controls[], [0.3, 0.12]);
  }
  const contact = state.obstacles.find((o) => o.x + o.w > dodo.x);
  const eta = contact ? (contact.x - dodo.x - DODO_W) / (state.speed * state.field.w) : 9;
  if (eta > 0.36) return idle;
  return best(state, PLANS, [0.5, 0.25, 0.12]);
}

function best(state: State, plans: Controls[], holds: number[]): Controls {
  let choice = plans[0] as Controls;
  let longest = -1;
  for (const plan of plans) {
    for (const hold of holds) {
      const seconds = survives(state, plan, hold, 1);
      if (seconds > longest + 0.05) {
        longest = seconds;
        choice = plan;
      }
    }
  }
  return choice;
}
