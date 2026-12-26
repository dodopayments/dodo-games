import {
  type Action,
  COLS,
  cellAt,
  fits,
  type Kind,
  landingRow,
  ROWS,
  RULES,
  type State,
  shapeOf,
} from './sim.ts';

/** The last column stays open for a long bar, which is how four rows go at once. */
const SHAFT = COLS - 1;
const BAR: Kind = 0;
/** Above this many rows the player stops waiting for a bar and takes any clear on offer. */
const NERVOUS = 11;

interface Spot {
  turn: number;
  x: number;
  value: number;
}

interface Outcome {
  board: number[];
  cleared: number;
}

function place(board: readonly number[], kind: Kind, turn: number, x: number, y: number): Outcome {
  const next = [...board];
  for (const [c, r] of shapeOf(kind, turn).cells) {
    if (y + r >= 0) next[(y + r) * COLS + x + c] = kind + 1;
  }
  const kept: number[] = [];
  for (let row = 0; row < ROWS; row++) {
    const line = next.slice(row * COLS, (row + 1) * COLS);
    if (line.includes(0)) kept.push(...line);
  }
  const missing = COLS * ROWS - kept.length;
  return { board: [...new Array<number>(missing).fill(0), ...kept], cleared: missing / COLS };
}

/** How comfortable a board is to keep building on. Higher is better. */
function judge({ board, cleared }: Outcome): number {
  const heights: number[] = [];
  let holes = 0;
  for (let col = 0; col < COLS; col++) {
    let top = 0;
    while (top < ROWS && cellAt(board, col, top) === 0) top++;
    heights.push(ROWS - top);
    for (let row = top + 1; row < ROWS; row++) if (cellAt(board, col, row) === 0) holes++;
  }
  const highest = Math.max(...heights);
  const nervous = highest > NERVOUS;
  let value = -holes * 9 - Math.max(0, highest - NERVOUS) ** 2 * 0.8 - highest * 0.3;
  for (let col = 0; col < SHAFT; col++) {
    const here = heights[col] ?? 0;
    const left = col > 0 ? (heights[col - 1] ?? 0) : ROWS;
    const right = col < SHAFT - 1 ? (heights[col + 1] ?? 0) : ROWS;
    if (col < SHAFT - 1) value -= Math.abs(here - right) * 0.7;
    // A gap three deep only fits a bar.
    value -= Math.max(0, Math.min(left, right) - here - 2) * 3;
  }
  if (!nervous) value -= (heights[SHAFT] ?? 0) * 2.5;
  if (cleared === 4) return value + 45;
  return value + cleared * (nervous ? 7 : cleared === 3 ? 1 : -3);
}

/** Every place a piece can reach from (x, y) by turning first and then sliding. */
function spots(board: readonly number[], kind: Kind, turn: number, x: number, y: number): [number, number][] {
  const found: [number, number][] = [];
  let at = x;
  for (let t = 0; t < 4; t++) {
    const facing = (turn + t) % 4;
    if (t > 0) {
      const kick = RULES.kicks.find((dx) => fits(board, kind, facing, at + dx, y));
      if (kick === undefined) break;
      at += kick;
    }
    for (const way of [-1, 1]) {
      for (let col = way < 0 ? at : at + 1; fits(board, kind, facing, col, y); col += way) {
        found.push([facing, col]);
      }
    }
  }
  return found;
}

function best(
  board: readonly number[],
  from: { kind: Kind; turn: number; x: number; y: number },
  next: Kind | undefined,
): Spot {
  let top: Spot = { turn: from.turn, x: from.x, value: -Infinity };
  for (const [turn, x] of spots(board, from.kind, from.turn, from.x, from.y)) {
    const y = landingRow(board, { id: 0, kind: from.kind, turn, x, y: from.y });
    if (y < 0) continue;
    const outcome = place(board, from.kind, turn, x, y);
    let value = judge(outcome);
    if (next !== undefined) {
      value = value * 0.4 + best(outcome.board, { kind: next, turn: 0, ...entry(next) }, undefined).value;
    }
    if (value > top.value) top = { turn, x, value };
  }
  return top;
}

const entry = (kind: Kind) => {
  const { w, h } = shapeOf(kind, 0);
  return { x: COLS / 2 - Math.floor(w / 2), y: h > 1 ? -1 : 0 };
};

/** What to do with the falling piece: store it, or where to put it. */
function decide(state: State): Spot | 'hold' {
  const { board, piece, queue, hold } = state;
  const [next, after] = queue;
  const now = best(board, piece, next);
  if (!state.canHold || next === undefined) return now;
  const swapped = hold ?? next;
  if (swapped === piece.kind) return now;
  const other = best(board, { kind: swapped, turn: 0, ...entry(swapped) }, hold === null ? after : next);
  // A bar is worth keeping for the shaft, so spending one from the store needs a better reason.
  const keep = piece.kind === BAR ? 5 : hold === BAR ? -5 : -1.5;
  return other.value + keep > now.value ? 'hold' : now;
}

/**
 * A steady player: looks at a new piece for a moment, then turns it, slides it over and drops it. Returns the
 * next key to press, or null while waiting. Paced in steps, so it plays the same on a slow machine.
 */
export function createPlayer(pace = 6) {
  let pieceId = -1;
  let plan: Spot | 'hold' = 'hold';
  let readyAt = 0;
  let last = '';

  return (state: State): Action | null => {
    const { piece, tick } = state;
    if (state.phase !== 'falling') return null;
    // The clock going far back means a new run, whose piece numbers start again.
    if (piece.id !== pieceId || readyAt > tick + pace * 2) {
      pieceId = piece.id;
      plan = decide(state);
      readyAt = tick + pace * 2;
      last = '';
    }
    if (tick < readyAt) return null;
    readyAt = tick + pace;
    // The last key did nothing, so the way there has closed since: look for another place.
    const pose = `${piece.turn} ${piece.x}`;
    if (pose === last) plan = decide(state);
    last = pose;
    if (plan === 'hold') return 'hold';
    if (piece.turn !== plan.turn) return 'turn';
    if (piece.x !== plan.x) return piece.x < plan.x ? 'right' : 'left';
    return 'drop';
  };
}
