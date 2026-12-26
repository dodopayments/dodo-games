import { STEP } from '../../engine/loop.ts';
import { chance, createRng, pick, type Rng } from '../../engine/rng.ts';

export const RULES = {
  /** Cells per side. */
  grid: 20,
  /** Milliseconds per cell at level 1, how much each level takes off, and the fastest it gets. */
  slowest: 145,
  perLevel: 9,
  fastest: 62,
  payment: 100,
  golden: 5,
  /** Payments in a row for each extra step of the multiplier. */
  chain: 5,
  paymentsPerLevel: 10,
  startVoids: 3,
  movingFrom: 3,
  movingChance: 0.6,
  /** Grid steps between two moves of a void. */
  voidEvery: 3,
  /** Seconds. */
  goldenStay: 6,
  goldenEvery: 15,
  goldenAfterMiss: 9,
  shield: 6,
  shieldEvery: 7,
  /** Turns that can wait while the chain crosses a cell. */
  queue: 3,
} as const;

export type Turn = 'up' | 'down' | 'left' | 'right';
export type Cause = 'wall' | 'self' | 'void';

export const MOVES: Record<Turn, readonly [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

const OPPOSITE: Record<Turn, Turn> = { up: 'down', down: 'up', left: 'right', right: 'left' };

/** Seconds from the fatal step until the head reaches what it hit. */
export const IMPACT: Record<Cause, number> = { wall: 0.07, self: 0.07, void: 0.2 };

export interface Cell {
  x: number;
  y: number;
}

export interface Item extends Cell {
  id: number;
}

export interface Golden extends Item {
  /** Seconds left. */
  stay: number;
}

export interface Void extends Item {
  /** Where a moving void is heading. A still one has none. */
  heading: Turn | null;
  /** Grid steps until it moves. */
  wait: number;
}

export interface State {
  tick: number;
  rng: Rng;
  nextId: number;
  phase: 'play' | 'dead';
  /** Cells of the chain, head first. */
  links: [Cell, ...Cell[]];
  /** Positions in `links` that were golden payments. */
  gold: number[];
  /** The two cells the tail left last, newest first, so the view can draw it leaving them. */
  trail: [Cell, Cell];
  /** The last step made the chain longer. */
  grew: boolean;
  heading: Turn;
  turns: Turn[];
  /** Grid steps so far, and milliseconds into the current one. */
  steps: number;
  timer: number;
  food: Item | null;
  golden: Golden | null;
  goldenIn: number;
  shieldItem: Item | null;
  /** Seconds of protection left. */
  shield: number;
  voids: Void[];
  payments: number;
  level: number;
  score: number;
  death: ({ cause: Cause } & Cell) | null;
  deadFor: number;
}

export type SnakeEvent =
  | { type: 'turn' }
  | { type: 'payment'; points: number; golden: boolean; at: Cell }
  | { type: 'level'; level: number }
  | { type: 'opened'; at: Cell }
  | { type: 'golden'; at: Cell }
  | { type: 'missed'; at: Cell }
  | { type: 'offer'; at: Cell }
  | { type: 'shield'; at: Cell }
  | { type: 'shieldDown' }
  | { type: 'blocked'; at: Cell }
  | { type: 'death'; cause: Cause }
  | { type: 'crash'; cause: Cause; at: Cell };

/** Milliseconds per cell. */
export const stepMs = (level: number) =>
  Math.max(RULES.fastest, RULES.slowest - (level - 1) * RULES.perLevel);

export const multiplier = (payments: number) => 1 + Math.floor(payments / RULES.chain);

export const same = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;

export const inside = ({ x, y }: Cell) => x >= 0 && x < RULES.grid && y >= 0 && y < RULES.grid;

export const ahead = ({ x, y }: Cell, turn: Turn): Cell => {
  const [dx, dy] = MOVES[turn];
  return { x: x + dx, y: y + dy };
};

export function createState(seed: number): State {
  const state: State = {
    tick: 0,
    rng: createRng(seed),
    nextId: 1,
    phase: 'play',
    links: [
      { x: 8, y: 10 },
      { x: 7, y: 10 },
      { x: 6, y: 10 },
    ],
    gold: [],
    trail: [
      { x: 5, y: 10 },
      { x: 4, y: 10 },
    ],
    grew: false,
    heading: 'right',
    turns: [],
    steps: 0,
    timer: 0,
    food: null,
    golden: null,
    goldenIn: RULES.goldenEvery,
    shieldItem: null,
    shield: 0,
    voids: [],
    payments: 0,
    level: 1,
    score: 0,
    death: null,
    deadFor: 0,
  };
  state.food = place(state, 0);
  for (let i = 0; i < RULES.startVoids; i++) openVoid(state, 0);
  return state;
}

export function step(state: State, turns: Turn[]): SnakeEvent[] {
  const events: SnakeEvent[] = [];
  state.tick++;
  if (state.death) {
    const { cause, x, y } = state.death;
    const before = state.deadFor;
    state.deadFor += STEP;
    if (before < IMPACT[cause] && state.deadFor >= IMPACT[cause])
      events.push({ type: 'crash', cause, at: { x, y } });
    return events;
  }
  for (const turn of turns) queueTurn(state, turn);
  if (state.shield > 0) {
    state.shield = Math.max(0, state.shield - STEP);
    if (state.shield === 0) events.push({ type: 'shieldDown' });
  }
  runGolden(state, events);
  state.timer += STEP * 1000;
  while (state.phase === 'play' && state.timer >= stepMs(state.level)) {
    state.timer -= stepMs(state.level);
    advance(state, events);
  }
  return events;
}

/** Turns wait in line, one per cell. Pressing the opposite of a turn that is still waiting corrects it. */
function queueTurn(state: State, turn: Turn): void {
  const { turns } = state;
  const last = turns.at(-1);
  if (last !== undefined && turn === OPPOSITE[last]) {
    turns[turns.length - 1] = turn;
    return;
  }
  const heading = last ?? state.heading;
  if (turn === heading || turn === OPPOSITE[heading] || turns.length >= RULES.queue) return;
  turns.push(turn);
}

function runGolden(state: State, events: SnakeEvent[]): void {
  const { golden } = state;
  if (golden) {
    golden.stay -= STEP;
    if (golden.stay > 0) return;
    state.golden = null;
    state.goldenIn = RULES.goldenAfterMiss;
    events.push({ type: 'missed', at: { x: golden.x, y: golden.y } });
    return;
  }
  state.goldenIn -= STEP;
  if (state.goldenIn > 0) return;
  const item = place(state, 4);
  if (!item) return;
  state.golden = { ...item, stay: RULES.goldenStay };
  events.push({ type: 'golden', at: { x: item.x, y: item.y } });
}

/** What the head would hit in this cell. */
function dangerAt(state: State, at: Cell): Cause | null {
  if (!inside(at)) return 'wall';
  // The last link moves out of its cell in the same step.
  if (state.links.slice(0, -1).some((link) => same(link, at))) return 'self';
  return state.voids.some((v) => same(v, at)) ? 'void' : null;
}

/** One grid step: the voids move first, then the head. */
function advance(state: State, events: SnakeEvent[]): void {
  const turn = state.turns.shift();
  if (turn) {
    state.heading = turn;
    events.push({ type: 'turn' });
  }
  moveVoids(state);

  const at = ahead(state.links[0], state.heading);
  const cause = dangerAt(state, at);
  if (cause === 'void' && state.shield > 0) {
    state.voids = state.voids.filter((v) => !same(v, at));
    events.push({ type: 'blocked', at });
  } else if (cause) {
    die(state, cause, at, events);
    return;
  }

  state.steps++;
  state.links.unshift(at);
  state.grew = true;
  if (state.food && same(state.food, at)) {
    earn(state, false, at, events);
    state.food = place(state, 0);
  } else if (state.golden && same(state.golden, at)) {
    state.golden = null;
    state.goldenIn = RULES.goldenEvery;
    earn(state, true, at, events);
  } else {
    state.grew = false;
    const left = state.links.pop();
    if (left) state.trail = [left, state.trail[0]];
    // A grid too full for a payment gets one as soon as a cell is free again.
    state.food ??= place(state, 0);
    if (state.shieldItem && same(state.shieldItem, at)) {
      state.shieldItem = null;
      state.shield = RULES.shield;
      events.push({ type: 'shield', at });
    }
  }
}

function earn(state: State, golden: boolean, at: Cell, events: SnakeEvent[]): void {
  state.payments++;
  const points = RULES.payment * (golden ? RULES.golden : 1) * multiplier(state.payments);
  state.score += points;
  if (golden) state.gold.push(state.links.length - 1);
  events.push({ type: 'payment', points, golden, at });

  if (state.payments % RULES.paymentsPerLevel === 0) {
    state.level++;
    events.push({ type: 'level', level: state.level });
    const hole = openVoid(state, state.level >= RULES.movingFrom ? RULES.movingChance : 0);
    if (hole) events.push({ type: 'opened', at: { x: hole.x, y: hole.y } });
  }
  if (!state.shieldItem && state.shield <= 0 && state.payments % RULES.shieldEvery === 0) {
    state.shieldItem = place(state, 3);
    if (state.shieldItem)
      events.push({ type: 'offer', at: { x: state.shieldItem.x, y: state.shieldItem.y } });
  }
}

function die(state: State, cause: Cause, at: Cell, events: SnakeEvent[]): void {
  state.phase = 'dead';
  state.death = { cause, ...at };
  state.timer = stepMs(state.level);
  state.turns = [];
  events.push({ type: 'death', cause });
}

function occupied(state: State, cell: Cell): boolean {
  const items = [state.food, state.golden, state.shieldItem];
  return (
    state.links.some((link) => same(link, cell)) ||
    state.voids.some((v) => same(v, cell)) ||
    items.some((item) => item !== null && same(item, cell))
  );
}

/** A random free cell at least `away` steps from the head, or null when there is none. */
function place(state: State, away: number): Item | null {
  const [head] = state.links;
  const free: Cell[] = [];
  for (let y = 0; y < RULES.grid; y++) {
    for (let x = 0; x < RULES.grid; x++) {
      if (Math.abs(x - head.x) + Math.abs(y - head.y) < away) continue;
      if (!occupied(state, { x, y })) free.push({ x, y });
    }
  }
  if (free.length === 0) return null;
  return { id: state.nextId++, ...pick(state.rng, free) };
}

function openVoid(state: State, movingChance: number): Void | null {
  const item = place(state, 5);
  if (!item) return null;
  const moving = chance(state.rng, movingChance);
  const hole: Void = {
    ...item,
    heading: moving ? pick(state.rng, ['up', 'down', 'left', 'right'] as const) : null,
    wait: RULES.voidEvery,
  };
  state.voids.push(hole);
  return hole;
}

/** Where a moving void goes next. It turns round at anything in its way, and stays put when boxed in. */
export function nextMove(state: State, hole: Void): (Cell & { heading: Turn }) | null {
  if (!hole.heading) return null;
  for (const heading of [hole.heading, OPPOSITE[hole.heading]]) {
    const at = ahead(hole, heading);
    if (inside(at) && !occupied(state, at)) return { ...at, heading };
  }
  return null;
}

function moveVoids(state: State): void {
  for (const hole of state.voids) {
    if (!hole.heading || --hole.wait > 0) continue;
    hole.wait = RULES.voidEvery;
    Object.assign(hole, nextMove(state, hole));
  }
}
