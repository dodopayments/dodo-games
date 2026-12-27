import { type Controls, DODO_X, edges, HIT_R, type Pipe, RULES, type State, step } from './sim.ts';

/** Steps looked ahead: at least one whole pipe at any speed. */
const HORIZON = 95;
/** A flap lifts the dodo about 70 px, so flapping this far under the middle swings evenly around it. */
const UNDER = 31;
/** Pixels of misjudgement a plan has to survive, since a player never flaps on the exact frame. */
const SLIPS = [0, 4, -4, 8, -8];
/** How far off the middle to aim, calmest first. Going from a high gap to a low one means cutting the corner. */
const AIMS = [0, 22, -22, 44, -44, 66, -66];

/**
 * A state to try things out on, without the pipes left behind. Every plan needs dozens of these, and
 * structuredClone takes many times as long.
 */
function trialOf(state: State): State {
  const near = state.pipes.filter((pipe) => pipe.x > DODO_X - RULES.pipeEvery);
  return {
    ...state,
    rng: { ...state.rng },
    dodo: { ...state.dodo },
    pipes: near.map((pipe) => ({ ...pipe })),
  };
}

function nextPipe(state: State): Pipe | undefined {
  return state.pipes.find((pipe) => edges(pipe).right + HIT_R > DODO_X);
}

/** Middle of the gap, where it will be when the dodo gets there. */
function middle(state: State, pipe: Pipe): number {
  const { top, gap, mode, x } = pipe;
  const arrival = state.tick + Math.max(0, (x - DODO_X) / state.speed);
  if (mode === 'wiggle_v') return top + gap / 2 + Math.sin(arrival * 0.08) * 35;
  if (mode === 'drop') return top + 20 + gap / 2;
  return top + gap / 2;
}

/** Flaps on sinking below a line under the middle of the gap. */
function flapAt(state: State, aim: number): boolean {
  const pipe = nextPipe(state);
  const line = (pipe ? middle(state, pipe) : state.field.h / 2) + UNDER + aim;
  const { y, vy } = state.dodo;
  return vy > -2.5 && y + Math.max(0, vy) > line;
}

/** Steps the dodo lives if it aims `aim` px off the middle of the next gap and dead centre after that. */
function lives(state: State, aim: number, slip: number): number {
  const trial = trialOf(state);
  trial.dodo.y += slip;
  const target = nextPipe(trial)?.id;
  for (let i = 0; i < HORIZON; i++) {
    const same = nextPipe(trial)?.id === target;
    step(trial, { flap: flapAt(trial, same ? aim : 0) });
    if (trial.phase === 'crashed') return i;
  }
  return HORIZON;
}

/**
 * Plays like a careful person: heads for the middle of the next gap and only cuts a corner when the middle
 * would not work out. `lag` is how many steps pass before a flap decided now takes effect.
 */
export function autoplay(state: State, lag = 0): Controls {
  const soon = trialOf(state);
  for (let i = 0; i < lag; i++) step(soon, { flap: false });
  if (soon.phase === 'crashed') return { flap: state.dodo.y > RULES.margin };
  let best = 0;
  let longest = -1;
  for (const aim of AIMS) {
    const steps = Math.min(...SLIPS.map((slip) => lives(soon, aim, slip)));
    if (steps > longest) {
      longest = steps;
      best = aim;
    }
    if (steps === HORIZON) break;
  }
  return { flap: flapAt(soon, best) };
}
