import { type Controls, RULES, type State, step } from './sim.ts';

/** One stretch of a plan: a direction and the jump button, for a number of steps. */
export interface Leg {
  x: number;
  held: boolean;
  steps: number;
}

const HORIZON = 230;
/** Steps the dodo must be able to stand where a plan has put it. */
const SETTLE = 16;
/** Steps between two looks at a plan that is under way. */
const REVIEW = 5;

const leg = (x: number, held: boolean, steps: number): Leg => ({ x, held, steps });

const RUN: Leg[][] = [[leg(1, false, 26)], [leg(1, false, 12)]];
const LEAPS: Leg[][] = [
  ...[29, 12, 3, 48, 66, 84, 105, 140, 190].map((hold) => [leg(1, true, hold), leg(1, false, 60)]),
  ...[8, 16, 24].flatMap((run) =>
    [12, 29, 60, 105].map((hold) => [leg(1, false, run), leg(1, true, hold), leg(1, false, 50)]),
  ),
  // Coming down steeply, for small places to land.
  ...[16, 30, 44].flatMap((push) =>
    [12, 29, 70].map((hold) =>
      hold < push
        ? [leg(1, true, hold), leg(1, false, push - hold), leg(0, false, 60)]
        : [leg(1, true, push), leg(0, true, hold - push), leg(0, false, 60)],
    ),
  ),
  [leg(0, true, 29), leg(1, true, 60), leg(1, false, 60)],
  [leg(0, true, 130), leg(1, true, 60), leg(1, false, 60)],
];
const RETREATS: Leg[][] = [
  [leg(0, true, 12), leg(0, false, 40)],
  [leg(0, true, 40), leg(0, false, 40)],
  [leg(-1, false, 14)],
  [leg(-1, true, 14), leg(-1, false, 30)],
];
const STAY: Leg[] = [leg(0, false, 14)];
const IN_AIR: Leg[][] = [
  ...[0, 6, 14, 24, 40, 60, 85, 120, 170].flatMap((hold) => [
    [leg(1, true, hold), leg(1, false, 90)],
    [leg(1, true, Math.min(hold, 14)), leg(0, true, Math.max(0, hold - 14)), leg(0, false, 90)],
  ]),
  ...[0, 14, 40, 85].map((hold) => [leg(0, true, hold), leg(0, false, 90)]),
  ...[30, 60, 100, 150].map((hold) => [leg(0, true, hold), leg(1, true, 70), leg(1, false, 60)]),
  ...[0, 30].map((hold) => [leg(-1, true, hold), leg(0, false, 60)]),
  // Lets go for a moment and opens the cape again further down.
  ...[8, 16].map((drop) => [leg(1, false, drop), leg(1, true, 80), leg(1, false, 60)]),
].map((plan) => plan.filter(({ steps }) => steps > 0));

function copy(state: State): State {
  return {
    ...state,
    rng: { ...state.rng },
    taken: state.taken.slice(),
    receipts: state.receipts.slice(),
    bubbles: state.bubbles.slice(),
    crumbled: state.crumbled.slice(),
    foes: state.foes.map((foe) => ({ ...foe })),
    dodo: { ...state.dodo },
  };
}

function legAt(plan: Leg[], at: number): { index: number; leg: Leg } | null {
  let end = 0;
  for (const [index, it] of plan.entries()) {
    end += it.steps;
    if (at < end) return { index, leg: it };
  }
  return null;
}

/** Plays a plan with the real rules, from step `from` of it. Higher is better, and below zero it costs a life. */
function worth(state: State, plan: Leg[], from: number, lag: number, now: Controls): number {
  const trial = copy(state);
  const start = { x: state.dodo.x, score: state.score, lives: state.lives };
  let last = now.held && !(from === 0 && plan[0]?.held);
  let stood = 0;
  let t = 0;
  for (; t < HORIZON; t++) {
    const next =
      t < lag ? { x: now.x, held: now.held } : (legAt(plan, from + t - lag)?.leg ?? { x: 0, held: false });
    const jumps = t >= lag && next.held && !last ? 1 : 0;
    if (t >= lag) last = next.held;
    const events = step(trial, { x: next.x, jumps, held: next.held });
    if (trial.lives < start.lives) return t - 1000;
    if (trial.phase === 'bank') return 1000 - t;
    if (state.shield && !trial.shield) return t - 500;
    // A spring is as good as standing: it always offers another try.
    if (t > lag && events.some((event) => event.type === 'spring')) break;
    stood = trial.dodo.grounded ? stood + 1 : 0;
    if (stood > SETTLE && t >= lag && !legAt(plan, from + t - lag + 1)) break;
    if (stood > 1 && plan.length > 1 && t > lag + 20) {
      // Landed: what matters now is whether it can stay.
      plan = [leg(0, false, 1)];
    }
  }
  // Ground gained per second, with a little extra for whatever was picked up on the way.
  const gained = trial.dodo.x - start.x + (trial.score - start.score) * 0.04;
  return 200 + (gained * 60) / (t + 30);
}

/**
 * Plays by trying a handful of moves with the real rules and taking the one that gets furthest safely. `lag` is how
 * many steps its answers take to arrive, for a player on the other side of a browser.
 */
export function createAutoplay(lag = 0): (state: State) => Controls {
  let plan: Leg[] = STAY;
  let since = 0;
  let level = -1;
  let reviewed = 0;
  let pressed = -1;
  let airborne = false;
  let now: Controls = { x: 0, jumps: 0, held: false };

  const rate = (state: State, legs: Leg[], from: number) => {
    const first = worth(state, legs, from, lag, now);
    return lag === 0 || first < 0 ? first : Math.min(first, worth(state, legs, from, lag * 2 + 1, now));
  };

  function choose(state: State): void {
    const { grounded } = state.dodo;
    let best = -Infinity;
    const consider = (plans: Leg[][]) => {
      for (const legs of plans) {
        const value = rate(state, legs, 0);
        if (value <= best) continue;
        best = value;
        plan = legs;
      }
    };
    if (!grounded) consider(IN_AIR);
    else {
      consider(RUN);
      consider(LEAPS);
      consider([STAY]);
      if (best < 0) consider(RETREATS);
    }
    since = state.tick;
    pressed = -1;
  }

  return (state) => {
    if (state.phase !== 'run') {
      plan = STAY;
      since = state.tick - 99;
      now = { x: 0, jumps: 0, held: false };
      return now;
    }
    const landed = airborne && state.dodo.grounded;
    airborne = !state.dodo.grounded;
    const elapsed = state.tick - since;
    const done = !legAt(plan, elapsed);
    const due = state.tick - reviewed >= REVIEW;
    if (state.level !== level || elapsed < 0 || done || (landed && elapsed > lag + 2)) choose(state);
    else if (due && rate(state, plan, elapsed) < 0) choose(state);
    if (due) reviewed = state.tick;
    level = state.level;
    const current = legAt(plan, state.tick - since);
    if (!current) return now;
    const { index } = current;
    const { x, held } = current.leg;
    const press = held && pressed < index && !(index > 0 && plan[index - 1]?.held);
    if (held) pressed = index;
    now = { x, held, jumps: press && !(airborne && now.held) ? 1 : 0 };
    return now;
  };
}

/** Runs into the nearest thing that costs a life. */
export function crash(state: State): Controls {
  const { x, vx } = state.dodo;
  const stuck = state.phase === 'run' && Math.abs(vx) < 0.5 && state.tick % 60 < 8;
  return {
    x: x < -100 ? 0 : 1,
    jumps: stuck && state.tick % 60 === 0 ? 1 : 0,
    held: stuck && state.tick % 60 < RULES.buffer,
  };
}
