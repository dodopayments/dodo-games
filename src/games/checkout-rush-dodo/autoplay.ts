import { charge, type Payment, RULES, type State } from './sim.ts';

/** Steps between seeing who is first in line and pressing the button: 250 to 400 ms. */
const REACTION = { min: 15, spread: 9 } as const;
/** With one answer to go, a good player lets the line grow a little before cashing in the settlement. */
const CROWD = 4;
/** Nobody is kept waiting below this much patience for it. */
const NERVE = 0.42;

/**
 * Plays like a quick human: looks at the front customer, takes a moment, answers. Returns the button to press,
 * or null while still reacting. Keep one per run.
 */
export function createPlayer(): (state: State) => Payment | null {
  let front = 0;
  let readyAt = 0;
  return (state) => {
    const customer = state.queue[0];
    if (!customer) return null;
    if (customer.id !== front || state.tick < readyAt - REACTION.min - REACTION.spread) {
      front = customer.id;
      readyAt = state.tick + REACTION.min + ((customer.id * 7) % (REACTION.spread + 1));
    }
    if (state.tick < readyAt) return null;
    const saving = charge(state.combo) === RULES.settleCombo - 1 && state.queue.length < CROWD;
    if (saving && state.queue.every((c) => c.patience > NERVE)) return null;
    return customer.pays;
  };
}
