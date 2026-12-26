import { RULES, type State, type Target } from './sim.ts';

/** Seconds between two whacks. */
const REST = 0.17;

/** Seconds a sharp player needs to see what popped up. A little different for every target. */
const reaction = (target: Target) => 0.2 + ((target.id * 37) % 10) / 90;

/**
 * The hole a good player would whack now, or -1. Legit payments are left alone. `patience` from 0 to 1 waits
 * through that much of a target's life first, for a demo that shows off what pops up.
 */
export function choose(state: State, patience = 0): number {
  const justSwung = state.targets.some((t) => t.pose === 'hit' && t.age < Math.min(REST, RULES.hitCooldown));
  if (justSwung) return -1;
  const seen = state.targets.filter(
    (t) => t.pose === 'up' && t.kind !== 'legit' && t.age >= Math.max(reaction(t), t.life * patience),
  );
  // Whatever leaves first goes first, and a bomb about to blow beats everything.
  const hurry = (t: Target) => t.life - t.age - (t.kind === 'decoy' ? 0.25 : 0);
  const next = seen.sort((a, b) => hurry(a) - hurry(b))[0];
  return next?.hole ?? -1;
}
