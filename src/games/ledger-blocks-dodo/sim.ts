import { createRng, type Rng, shuffle } from '../../engine/rng.ts';

export const COLS = 10;
export const ROWS = 20;
/** Milliseconds in one step. */
const STEP_MS = 1000 / 60;

export const RULES = {
  /** Milliseconds between gravity steps. */
  gravity: { start: 820, perLevel: 68, fastest: 90 },
  linesPerLevel: 10,
  linePoints: [0, 100, 300, 500, 800],
  softPoint: 1,
  hardPoint: 2,
  clearMs: 170,
  dangerRows: 4,
  dangerTickMs: 680,
  /** Columns tried, in this order, when a turned piece does not fit. */
  kicks: [0, -1, 1, -2, 2],
  queue: 5,
  /** Held keys: steps before the first repeat, then steps between repeats. */
  repeat: { delay: 10, every: 2 },
} as const;

export type Kind = 0 | 1 | 2 | 3 | 4 | 5 | 6;
type Matrix = readonly (readonly number[])[];

/** I, O, T, S, Z, J, L as they enter the well. */
const ENTRY: readonly Matrix[] = [
  [[1, 1, 1, 1]],
  [
    [1, 1],
    [1, 1],
  ],
  [
    [0, 1, 0],
    [1, 1, 1],
  ],
  [
    [0, 1, 1],
    [1, 1, 0],
  ],
  [
    [1, 1, 0],
    [0, 1, 1],
  ],
  [
    [1, 0, 0],
    [1, 1, 1],
  ],
  [
    [0, 0, 1],
    [1, 1, 1],
  ],
];
export const KINDS: readonly Kind[] = [0, 1, 2, 3, 4, 5, 6];

/** One orientation of a piece. Cells are [column, row] from its top left corner. */
export interface Shape {
  w: number;
  h: number;
  cells: readonly (readonly [number, number])[];
}

const clockwise = (m: Matrix): Matrix =>
  (m[0] ?? []).map((_, c) => m.map((_, r) => m[m.length - 1 - r]?.[c] ?? 0));

const toShape = (m: Matrix): Shape => ({
  w: m[0]?.length ?? 0,
  h: m.length,
  cells: m.flatMap((row, r) => row.flatMap((filled, c) => (filled ? [[c, r] as const] : []))),
});

const SHAPES: readonly (readonly Shape[])[] = ENTRY.map((entry) => {
  const turns = [entry];
  for (let t = 1; t < 4; t++) turns.push(clockwise(turns[t - 1] ?? entry));
  return turns.map(toShape);
});

export function shapeOf(kind: Kind, turn: number): Shape {
  const shape = SHAPES[kind]?.[turn % 4];
  if (!shape) throw new Error(`No piece ${kind}`);
  return shape;
}

export interface Piece {
  id: number;
  kind: Kind;
  /** Quarter turns clockwise, 0 to 3. */
  turn: number;
  /** Column and row of the top left corner. Rows above the board are negative. */
  x: number;
  y: number;
}

export interface State {
  tick: number;
  rng: Rng;
  phase: 'falling' | 'clearing' | 'over';
  /** Row by row from the top. 0 is empty, anything else is the kind plus one. */
  board: number[];
  piece: Piece;
  hold: Kind | null;
  canHold: boolean;
  queue: Kind[];
  bag: Kind[];
  score: number;
  level: number;
  lines: number;
  combo: number;
  /** Steps since gravity last acted. One clock for the whole run. */
  sinceDrop: number;
  /** Full rows waiting to be taken out, and steps since they filled. */
  rows: number[];
  sinceClear: number;
  danger: boolean;
  sinceWarning: number;
  /** Key repeat: which way the held key pushes and the steps left until it does. */
  slide: { way: -1 | 0 | 1; wait: number };
  sinkWait: number;
}

export type Action = 'left' | 'right' | 'down' | 'turn' | 'drop' | 'hold';

export interface Controls {
  /** Fresh presses since the last step, in order. */
  presses: Action[];
  left: boolean;
  right: boolean;
  down: boolean;
}

export type BlockEvent =
  | { type: 'slide'; way: -1 | 1 }
  | { type: 'turn' }
  | { type: 'soft' }
  | { type: 'drop'; piece: Piece; from: number }
  | { type: 'hold' }
  | { type: 'lock'; piece: Piece; hard: boolean }
  | { type: 'clear'; rows: number[]; points: number }
  | { type: 'collapse'; rows: number[]; clean: boolean }
  | { type: 'batch' }
  | { type: 'level'; level: number }
  | { type: 'warning' }
  | { type: 'over' };

export const dropInterval = (level: number) =>
  Math.max(RULES.gravity.fastest, RULES.gravity.start - (level - 1) * RULES.gravity.perLevel);

const due = (steps: number, ms: number) => steps * STEP_MS >= ms;

export const cellAt = (board: readonly number[], col: number, row: number) => board[row * COLS + col] ?? 0;

export function fits(board: readonly number[], kind: Kind, turn: number, x: number, y: number): boolean {
  return shapeOf(kind, turn).cells.every(([c, r]) => {
    const col = x + c;
    const row = y + r;
    return col >= 0 && col < COLS && row < ROWS && (row < 0 || cellAt(board, col, row) === 0);
  });
}

/** Row the piece would land on if dropped now. */
export function landingRow(board: readonly number[], { kind, turn, x, y }: Piece): number {
  let row = y;
  while (fits(board, kind, turn, x, row + 1)) row++;
  return row;
}

export function createState(seed: number): State {
  const state: State = {
    tick: 0,
    rng: createRng(seed),
    phase: 'falling',
    board: new Array<number>(COLS * ROWS).fill(0),
    piece: { id: 0, kind: 0, turn: 0, x: 0, y: 0 },
    hold: null,
    canHold: true,
    queue: [],
    bag: [],
    score: 0,
    level: 1,
    lines: 0,
    combo: 0,
    sinceDrop: 0,
    rows: [],
    sinceClear: 0,
    danger: false,
    // Already due, so the first warning sounds the moment the stack gets too high.
    sinceWarning: RULES.dangerTickMs,
    slide: { way: 0, wait: 0 },
    sinkWait: 0,
  };
  refill(state);
  spawn(state, nextInQueue(state), []);
  return state;
}

function refill(state: State): void {
  while (state.queue.length < RULES.queue) {
    if (state.bag.length === 0) state.bag = shuffle(state.rng, KINDS);
    const kind = state.bag.pop();
    if (kind !== undefined) state.queue.push(kind);
  }
}

function nextInQueue(state: State): Kind {
  const kind = state.queue.shift();
  if (kind === undefined) throw new Error('The queue is never empty');
  refill(state);
  return kind;
}

function spawn(state: State, kind: Kind, events: BlockEvent[]): void {
  const { w, h } = shapeOf(kind, 0);
  const x = COLS / 2 - Math.floor(w / 2);
  const y = h > 1 ? -1 : 0;
  const open = fits(state.board, kind, 0, x, y);
  state.piece = { id: state.piece.id + 1, kind, turn: 0, x, y: open ? y : 0 };
  state.canHold = true;
  state.sinkWait = RULES.repeat.delay;
  if (!open && !fits(state.board, kind, 0, x, 0)) end(state, events);
}

function end(state: State, events: BlockEvent[]): void {
  state.phase = 'over';
  state.danger = false;
  events.push({ type: 'over' });
}

function shift(state: State, dx: number, dy: number): boolean {
  const { piece, board } = state;
  if (!fits(board, piece.kind, piece.turn, piece.x + dx, piece.y + dy)) return false;
  piece.x += dx;
  piece.y += dy;
  return true;
}

function turnPiece(state: State, events: BlockEvent[]): void {
  const { piece, board } = state;
  const turn = (piece.turn + 1) % 4;
  const kick = RULES.kicks.find((dx) => fits(board, piece.kind, turn, piece.x + dx, piece.y));
  if (kick === undefined) return;
  piece.turn = turn;
  piece.x += kick;
  events.push({ type: 'turn' });
}

function softDrop(state: State, events: BlockEvent[]): void {
  if (!shift(state, 0, 1)) {
    lock(state, events, false);
    return;
  }
  state.score += RULES.softPoint;
  events.push({ type: 'soft' });
}

function hardDrop(state: State, events: BlockEvent[]): void {
  const { piece } = state;
  const from = piece.y;
  piece.y = landingRow(state.board, piece);
  state.score += (piece.y - from) * RULES.hardPoint;
  events.push({ type: 'drop', piece: { ...piece }, from });
  lock(state, events, true);
}

function holdPiece(state: State, events: BlockEvent[]): void {
  if (!state.canHold) return;
  const stored = state.hold;
  state.hold = state.piece.kind;
  spawn(state, stored ?? nextInQueue(state), events);
  state.canHold = false;
  events.push({ type: 'hold' });
}

function lock(state: State, events: BlockEvent[], hard: boolean): void {
  const { piece, board } = state;
  if (piece.y < 0) {
    end(state, events);
    return;
  }
  for (const [c, r] of shapeOf(piece.kind, piece.turn).cells) {
    board[(piece.y + r) * COLS + piece.x + c] = piece.kind + 1;
  }
  events.push({ type: 'lock', piece: { ...piece }, hard });

  const rows: number[] = [];
  for (let row = 0; row < ROWS; row++) {
    if (board.slice(row * COLS, (row + 1) * COLS).every((cell) => cell !== 0)) rows.push(row);
  }
  if (rows.length > 0) {
    startClear(state, rows, events);
    return;
  }
  state.combo = 0;
  updateDanger(state);
  spawn(state, nextInQueue(state), events);
}

function startClear(state: State, rows: number[], events: BlockEvent[]): void {
  const points = (RULES.linePoints[rows.length] ?? 0) * state.level;
  state.phase = 'clearing';
  state.rows = rows;
  state.sinceClear = 0;
  state.score += points;
  state.lines += rows.length;
  state.combo++;
  const level = Math.floor(state.lines / RULES.linesPerLevel) + 1;
  const levelled = level > state.level;
  state.level = level;
  events.push({ type: 'clear', rows: [...rows], points });
  if (levelled) events.push({ type: 'level', level });
  if (rows.length === 4) events.push({ type: 'batch' });
}

function finishClear(state: State, events: BlockEvent[]): void {
  const { rows } = state;
  const kept = state.board.filter((_, i) => !rows.includes(Math.floor(i / COLS)));
  state.board = [...new Array<number>(rows.length * COLS).fill(0), ...kept];
  state.rows = [];
  state.phase = 'falling';
  events.push({ type: 'collapse', rows, clean: state.board.every((cell) => cell === 0) });
  updateDanger(state);
  spawn(state, nextInQueue(state), events);
}

function updateDanger(state: State): void {
  state.danger = state.board.slice(0, RULES.dangerRows * COLS).some((cell) => cell !== 0);
}

function act(state: State, action: Action, events: BlockEvent[]): void {
  switch (action) {
    case 'left':
    case 'right': {
      const way = action === 'left' ? -1 : 1;
      state.slide = { way, wait: RULES.repeat.delay };
      if (state.phase === 'falling' && shift(state, way, 0)) events.push({ type: 'slide', way });
      break;
    }
    case 'down':
      state.sinkWait = RULES.repeat.delay;
      if (state.phase === 'falling') softDrop(state, events);
      break;
    case 'turn':
      if (state.phase === 'falling') turnPiece(state, events);
      break;
    case 'drop':
      if (state.phase === 'falling') hardDrop(state, events);
      break;
    case 'hold':
      if (state.phase === 'falling') holdPiece(state, events);
      break;
  }
}

/** The newest of left and right wins. A held direction stays charged between pieces, so the next one follows at once. */
function repeatSlide(state: State, input: Controls, events: BlockEvent[]): void {
  const { slide } = state;
  const { way } = slide;
  if (way === 0 || !(way < 0 ? input.left : input.right)) {
    state.slide = { way: input.left ? -1 : input.right ? 1 : 0, wait: RULES.repeat.delay };
    return;
  }
  slide.wait--;
  if (slide.wait > 0 || state.phase !== 'falling') return;
  slide.wait = RULES.repeat.every;
  if (shift(state, way, 0)) events.push({ type: 'slide', way });
}

/** Every new piece starts the delay again, so it never rushes down because of the last one. */
function repeatSink(state: State, input: Controls, events: BlockEvent[]): void {
  if (!input.down) state.sinkWait = RULES.repeat.delay;
  if (!input.down || state.phase !== 'falling') return;
  state.sinkWait--;
  if (state.sinkWait > 0) return;
  state.sinkWait = RULES.repeat.every;
  softDrop(state, events);
}

export function step(state: State, input: Controls): BlockEvent[] {
  const events: BlockEvent[] = [];
  state.tick++;
  if (state.phase === 'over') return events;

  state.sinceDrop++;
  state.sinceWarning++;

  if (state.phase === 'clearing') {
    state.sinceClear++;
    if (due(state.sinceClear, RULES.clearMs)) {
      finishClear(state, events);
      return events;
    }
  }
  const { presses } = input;
  for (const action of presses) act(state, action, events);
  if (!presses.includes('left') && !presses.includes('right')) repeatSlide(state, input, events);
  if (!presses.includes('down')) repeatSink(state, input, events);

  if (state.phase === 'falling' && due(state.sinceDrop, dropInterval(state.level))) {
    if (!shift(state, 0, 1)) lock(state, events, false);
    state.sinceDrop = 0;
  }
  if (state.phase === 'falling' && state.danger && due(state.sinceWarning, RULES.dangerTickMs)) {
    state.sinceWarning = 0;
    events.push({ type: 'warning' });
  }
  return events;
}
