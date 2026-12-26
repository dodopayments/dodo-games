import { STEP } from '../../engine/loop.ts';
import { chance, createRng, pick, type Rng } from '../../engine/rng.ts';

export const GRID = 4;
export const CELLS = GRID * GRID;

export const RULES = {
  startTiles: 2,
  /** Odds that a new tile is a 1. Otherwise it is a 2. */
  oneOdds: 0.9,
  comboBase: 25,
  refunds: 1,
  milestones: [64, 512, 2048],
  win: 2048,
  /** Steps after a move in which the next one waits, so two quick turns are both seen and both count. */
  moveGap: 4,
  /** Seconds. */
  comboShown: 1.4,
  winDelay: 1.1,
} as const;

/** One name per doubling, for tiles 1 to 65536. A 4 by 4 board cannot hold more. */
const LABELS = '$1 $5 $25 $100 $250 $500 $1K $10K $100K $1M $100M $1B $2B $4B $8B $16B $32B'.split(' ');
export const TOP_LEVEL = LABELS.length - 1;

/** How often a tile has doubled: 0 for tile 1, 11 for tile 2048. */
export const levelOf = (value: number) => Math.log2(value);
export const labelFor = (value: number) => LABELS[levelOf(value)] ?? '';

export const DIRECTIONS = ['left', 'up', 'right', 'down'] as const;
export type Direction = (typeof DIRECTIONS)[number];

export interface Tile {
  id: number;
  /** 0 to 15, along the rows from the back left. */
  cell: number;
  value: number;
}

/** Tile `id` stays and doubles, tile `eaten` is gone. */
export interface Merge {
  id: number;
  eaten: number;
  cell: number;
  value: number;
}

export interface State {
  tick: number;
  rng: Rng;
  /** `won` is the pause at the 2048 tile, until the player chooses to go on. */
  phase: 'play' | 'won' | 'over';
  tiles: Tile[];
  nextId: number;
  score: number;
  /** Milestone tiles already celebrated in this run. */
  reached: number[];
  refunds: number;
  /** The board before the last move. */
  undo: { tiles: Tile[]; score: number; reached: number[] } | null;
  /** The player went on after winning, so 2048 does not stop the run again. */
  endless: boolean;
  /** Steps until the next move may start. */
  gap: number;
  /** A move made during that time. */
  buffered: Direction | null;
  combo: { merges: number; bonus: number; left: number };
  winIn: number;
}

export type Command = { type: 'move'; direction: Direction } | { type: 'refund' } | { type: 'keepGoing' };

export type CityEvent =
  | { type: 'moved'; direction: Direction; merges: Merge[]; spawned: number }
  | { type: 'blocked'; direction: Direction }
  | { type: 'combo'; merges: number; bonus: number }
  | { type: 'milestone'; value: number; cell: number }
  | { type: 'won' }
  | { type: 'refund' }
  | { type: 'over' };

export function createState(seed: number): State {
  const state: State = {
    tick: 0,
    rng: createRng(seed),
    phase: 'play',
    tiles: [],
    nextId: 1,
    score: 0,
    reached: [],
    refunds: RULES.refunds,
    undo: null,
    endless: false,
    gap: 0,
    buffered: null,
    combo: { merges: 0, bonus: 0, left: 0 },
    winIn: 0,
  };
  for (let i = 0; i < RULES.startTiles; i++) spawn(state);
  return state;
}

/** Cells of one line, starting at the side tiles move towards. */
const LINES = Object.fromEntries(
  DIRECTIONS.map((direction) => [
    direction,
    Array.from({ length: GRID }, (_, line) =>
      Array.from({ length: GRID }, (_, i) => {
        const along = direction === 'left' || direction === 'up' ? i : GRID - 1 - i;
        return direction === 'left' || direction === 'right' ? line * GRID + along : along * GRID + line;
      }),
    ),
  ]),
) as Record<Direction, number[][]>;

/** Where every tile ends up. Pure, so the autoplay can look ahead with the same rules. */
export function slide(
  tiles: readonly Tile[],
  direction: Direction,
): { tiles: Tile[]; merges: Merge[]; changed: boolean } {
  const board: (Tile | undefined)[] = Array(CELLS).fill(undefined);
  for (const tile of tiles) board[tile.cell] = tile;
  const moved: Tile[] = [];
  const merges: Merge[] = [];
  let changed = false;
  for (const line of LINES[direction]) {
    let place = 0;
    /** The last tile put down, while it may still merge. */
    let open: Tile | undefined;
    for (const from of line) {
      const tile = board[from];
      if (!tile) continue;
      if (open?.value === tile.value) {
        open.value *= 2;
        merges.push({ id: open.id, eaten: tile.id, cell: open.cell, value: open.value });
        open = undefined;
        changed = true;
        continue;
      }
      const cell = line[place++] ?? from;
      open = { id: tile.id, cell, value: tile.value };
      moved.push(open);
      changed ||= cell !== from;
    }
  }
  return { tiles: moved, merges, changed };
}

export function emptyCells(tiles: readonly Tile[]): number[] {
  const taken = new Set(tiles.map((tile) => tile.cell));
  return Array.from({ length: CELLS }, (_, cell) => cell).filter((cell) => !taken.has(cell));
}

export const canMove = (tiles: readonly Tile[]) =>
  tiles.length < CELLS || DIRECTIONS.some((direction) => slide(tiles, direction).changed);

export const canRefund = (state: State) => state.phase === 'play' && state.refunds > 0 && state.undo !== null;

/** Puts a new tile on a random empty cell and returns its id. */
function spawn(state: State): number {
  const id = state.nextId++;
  const cell = pick(state.rng, emptyCells(state.tiles));
  state.tiles.push({ id, cell, value: chance(state.rng, RULES.oneOdds) ? 1 : 2 });
  return id;
}

export function step(state: State, commands: Command[]): CityEvent[] {
  const events: CityEvent[] = [];
  state.tick++;
  state.combo.left = Math.max(0, state.combo.left - STEP);
  if (state.phase === 'over') return events;
  state.gap = Math.max(0, state.gap - 1);

  if (state.phase === 'won') {
    if (state.winIn > 0) {
      state.winIn = Math.max(0, state.winIn - STEP);
      if (state.winIn === 0) events.push({ type: 'won' });
    } else if (commands.some((command) => command.type === 'keepGoing')) {
      state.phase = 'play';
      state.endless = true;
      endIfStuck(state, events);
    }
    return events;
  }

  if (state.gap === 0 && state.buffered) {
    const direction = state.buffered;
    state.buffered = null;
    move(state, direction, events);
  }
  for (const command of commands) {
    if (command.type === 'refund') refund(state, events);
    else if (command.type === 'move') {
      if (state.gap > 0) state.buffered = command.direction;
      else move(state, command.direction, events);
    }
  }
  return events;
}

function move(state: State, direction: Direction, events: CityEvent[]): void {
  if (state.phase !== 'play') return;
  const { tiles, merges, changed } = slide(state.tiles, direction);
  if (!changed) {
    events.push({ type: 'blocked', direction });
    return;
  }
  state.undo = { tiles: state.tiles, score: state.score, reached: [...state.reached] };
  state.tiles = tiles;
  state.gap = RULES.moveGap;
  for (const merge of merges) state.score += merge.value;
  const bonus = RULES.comboBase * merges.length * (merges.length - 1);
  events.push({ type: 'moved', direction, merges, spawned: spawn(state) });
  if (bonus > 0) {
    state.score += bonus;
    state.combo = { merges: merges.length, bonus, left: RULES.comboShown };
    events.push({ type: 'combo', merges: merges.length, bonus });
  }
  celebrate(state, merges, events);
  endIfStuck(state, events);
}

function celebrate(state: State, merges: Merge[], events: CityEvent[]): void {
  for (const { value, cell } of merges) {
    if (!RULES.milestones.some((milestone) => milestone === value) || state.reached.includes(value)) continue;
    state.reached.push(value);
    events.push({ type: 'milestone', value, cell });
    if (value !== RULES.win || state.endless) continue;
    state.phase = 'won';
    state.winIn = RULES.winDelay;
    state.buffered = null;
  }
}

function endIfStuck(state: State, events: CityEvent[]): void {
  if (state.phase !== 'play' || canMove(state.tiles)) return;
  state.phase = 'over';
  events.push({ type: 'over' });
}

function refund(state: State, events: CityEvent[]): void {
  if (!canRefund(state) || !state.undo) return;
  Object.assign(state, state.undo);
  state.undo = null;
  state.refunds--;
  state.buffered = null;
  state.combo.left = 0;
  events.push({ type: 'refund' });
}
