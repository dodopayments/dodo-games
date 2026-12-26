import { describe, expect, it } from 'vitest';
import { createPlayer } from './autoplay.ts';
import {
  type Action,
  type BlockEvent,
  COLS,
  type Controls,
  cellAt,
  createState,
  dropInterval,
  type Kind,
  landingRow,
  ROWS,
  RULES,
  type State,
  shapeOf,
  step,
} from './sim.ts';

const [I, O, T, S, Z, J, L] = [0, 1, 2, 3, 4, 5, 6] as const;
const IDLE: Controls = { presses: [], left: false, right: false, down: false };
const press = (state: State, ...presses: Action[]) => step(state, { ...IDLE, presses });

function wait(state: State, steps: number, input: Partial<Controls> = {}): BlockEvent[] {
  const events: BlockEvent[] = [];
  for (let i = 0; i < steps; i++) events.push(...step(state, { ...IDLE, ...input }));
  return events;
}

const typesOf = (events: BlockEvent[]) => events.map((event) => event.type);

/** A run whose falling piece and queue are known. Pieces after those are Os. */
function runWith(...kinds: [Kind, ...Kind[]]): State {
  const state = createState(1);
  const [first, ...rest] = kinds;
  const { w, h } = shapeOf(first, 0);
  Object.assign(state.piece, { kind: first, turn: 0, x: 5 - Math.floor(w / 2), y: h > 1 ? -1 : 0 });
  state.queue = [...rest, O, O, O, O, O].slice(0, 5) as Kind[];
  return state;
}

/** Fills whole rows from the bottom up, leaving the given columns open. */
function fill(state: State, rows: number, open: number[]): void {
  for (let row = ROWS - rows; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) state.board[row * COLS + col] = open.includes(col) ? 0 : 1;
  }
}

/** Sends the falling I down the last column. */
const barDown = (state: State) => press(state, 'turn', ...Array<Action>(9).fill('right'), 'drop');

const picture = ({ kind, turn }: { kind: Kind; turn: number }) => {
  const { w, h, cells } = shapeOf(kind, turn);
  const rows = Array.from({ length: h }, () => Array<string>(w).fill('.'));
  for (const [c, r] of cells) (rows[r] as string[])[c] = '#';
  return rows.map((row) => row.join(''));
};

describe('pieces', () => {
  it('have the original matrices', () => {
    expect([I, O, T, S, Z, J, L].map((kind) => picture({ kind, turn: 0 }))).toEqual([
      ['####'],
      ['##', '##'],
      ['.#.', '###'],
      ['.##', '##.'],
      ['##.', '.##'],
      ['#..', '###'],
      ['..#', '###'],
    ]);
  });

  it('turn clockwise and are back after four turns', () => {
    expect(picture({ kind: J, turn: 1 })).toEqual(['##', '#.', '#.']);
    expect(picture({ kind: J, turn: 2 })).toEqual(['###', '..#']);
    expect(picture({ kind: J, turn: 3 })).toEqual(['.#', '.#', '##']);
    const state = runWith(J);
    press(state, 'turn', 'turn', 'turn', 'turn');
    expect(state.piece).toMatchObject({ turn: 0, x: 4, y: -1 });
  });

  it.each([
    [I, 3, 0],
    [O, 4, -1],
    [T, 4, -1],
    [L, 4, -1],
  ])('piece %i enters at column %i, row %i', (kind, x, y) => {
    const state = runWith(O, kind);
    press(state, 'drop');
    expect(state.piece).toMatchObject({ kind, turn: 0, x, y });
  });

  it('come out of a bag holding each of the seven once', () => {
    const state = createState(42);
    const dealt: Kind[] = [];
    while (dealt.length < 28) {
      dealt.push(state.piece.kind);
      state.board.fill(0);
      press(state, 'drop');
    }
    for (let bag = 0; bag < 4; bag++) {
      expect(dealt.slice(bag * 7, bag * 7 + 7).sort()).toEqual([I, O, T, S, Z, J, L]);
    }
    expect(state.queue).toHaveLength(RULES.queue);
  });
});

describe('turning next to something', () => {
  /** A J standing upright at column 4, about to turn with its long side on top. */
  it.each<[string, [number, number][], number | null]>([
    ['stays in its column when there is room', [], 4],
    ['first tries one left', [[6, 6]], 3],
    [
      'then one right',
      [
        [6, 6],
        [3, 5],
      ],
      5,
    ],
    [
      'then two left',
      [
        [6, 6],
        [5, 6],
        [7, 6],
      ],
      2,
    ],
    [
      'then two right',
      [
        [6, 6],
        [3, 5],
        [7, 6],
      ],
      6,
    ],
    [
      'and does not turn when none of them fit',
      [
        [6, 6],
        [3, 5],
        [7, 6],
        [8, 6],
      ],
      null,
    ],
  ])('%s', (_, blocked, column) => {
    const state = runWith(J);
    Object.assign(state.piece, { turn: 1, x: 4, y: 5 });
    for (const [col, row] of blocked) state.board[row * COLS + col] = 1;
    const events = press(state, 'turn');
    expect(state.piece).toMatchObject(column === null ? { turn: 1, x: 4 } : { turn: 2, x: column, y: 5 });
    expect(typesOf(events).includes('turn')).toBe(column !== null);
  });

  it('never pushes a piece up off the floor', () => {
    const state = runWith(I);
    state.piece.y = ROWS - 1;
    press(state, 'turn');
    expect(state.piece).toMatchObject({ turn: 0, y: ROWS - 1 });
  });
});

describe('falling', () => {
  it('speeds up by 68 ms a level down to 90 ms', () => {
    expect([1, 2, 5, 11, 12, 30].map(dropInterval)).toEqual([820, 752, 548, 140, 90, 90]);
  });

  it.each([
    [1, 50],
    [5, 33],
    [12, 6],
  ])('at level %i takes %i steps a row', (level, steps) => {
    const state = runWith(T);
    state.level = level;
    wait(state, steps - 1);
    expect(state.piece.y).toBe(-1);
    wait(state, 1);
    expect(state.piece.y).toBe(0);
  });

  it('keeps one clock for the whole run', () => {
    const state = runWith(T, T);
    wait(state, 40);
    press(state, 'drop');
    wait(state, 9);
    expect(state.piece).toMatchObject({ id: 2, y: 0 });
  });

  it('locks on the first gravity step that finds ground, without a delay', () => {
    const state = runWith(O);
    state.piece.y = ROWS - 2;
    wait(state, 49);
    expect(state.piece.id).toBe(1);
    expect(typesOf(wait(state, 1))).toContain('lock');
    expect(cellAt(state.board, 4, ROWS - 1)).toBe(O + 1);
    expect(state.score).toBe(0);
  });

  it('soft drop gives a point per row and locks on the ground', () => {
    const state = runWith(O);
    press(state, 'down', 'down', 'down');
    expect(state.score).toBe(3);
    state.piece.y = ROWS - 2;
    expect(typesOf(press(state, 'down'))).toEqual(['lock']);
    expect(state.score).toBe(3);
  });

  it('hard drop gives two points per row and locks where the ghost was', () => {
    const state = runWith(O);
    fill(state, 3, [0]);
    expect(landingRow(state.board, state.piece)).toBe(15);
    const events = press(state, 'drop');
    expect(typesOf(events)).toEqual(['drop', 'lock']);
    expect(state.score).toBe(16 * RULES.hardPoint);
    expect(cellAt(state.board, 4, 15)).toBe(O + 1);
    expect(state.piece.id).toBe(2);
  });
});

describe('key repeat', () => {
  const { delay, every } = RULES.repeat;
  /** Columns moved while a key pressed on step 0 stays down for some steps more. */
  function heldFor(steps: number): number {
    const state = runWith(O);
    const start = state.piece.x;
    step(state, { ...IDLE, presses: ['left'], left: true });
    wait(state, steps, { left: true });
    return start - state.piece.x;
  }

  it('waits, then repeats steadily', () => {
    expect(heldFor(0)).toBe(1);
    expect(heldFor(delay - 1)).toBe(1);
    expect(heldFor(delay)).toBe(2);
    expect(heldFor(delay + every)).toBe(3);
  });

  it('moves once for a tap shorter than a step', () => {
    const state = runWith(O);
    press(state, 'right');
    wait(state, delay * 3);
    expect(state.piece.x).toBe(5);
  });

  it('follows the newest of two held keys', () => {
    const state = runWith(O);
    step(state, { ...IDLE, presses: ['left'], left: true });
    step(state, { ...IDLE, presses: ['right'], left: true, right: true });
    wait(state, delay, { left: true, right: true });
    expect(state.piece.x).toBe(5);
    // Letting go of it hands over to the other one, after its own delay.
    wait(state, delay, { left: true });
    expect(state.piece.x).toBe(5);
    wait(state, 1, { left: true });
    expect(state.piece.x).toBe(4);
  });

  it('carries a held direction over to the next piece', () => {
    const state = runWith(O, O);
    step(state, { ...IDLE, presses: ['left'], left: true });
    wait(state, delay + every * 5, { left: true });
    step(state, { ...IDLE, presses: ['drop'], left: true });
    wait(state, every, { left: true });
    expect(state.piece).toMatchObject({ id: 2, x: 3 });
  });

  it('starts the soft drop delay again for a new piece', () => {
    const state = runWith(O, O);
    state.piece.y = ROWS - 3;
    step(state, { ...IDLE, presses: ['down'], down: true });
    wait(state, delay, { down: true });
    expect(state.piece).toMatchObject({ id: 2, y: -1 });
    wait(state, delay - 1, { down: true });
    expect(state.piece.y).toBe(-1);
    wait(state, 1, { down: true });
    expect(state.piece.y).toBe(0);
    expect(state.score).toBe(2);
  });
});

describe('hold', () => {
  it('takes the next piece when it is empty, then swaps', () => {
    const state = runWith(T, S, Z);
    press(state, 'turn', 'hold');
    expect(state).toMatchObject({ hold: T, piece: { kind: S }, canHold: false });
    press(state, 'drop');
    expect(state).toMatchObject({ canHold: true, piece: { kind: Z } });
    press(state, 'hold');
    expect(state).toMatchObject({ hold: Z, piece: { kind: T, turn: 0, x: 4, y: -1 } });
  });

  it('works once per piece', () => {
    const state = runWith(T, S);
    press(state, 'hold');
    expect(press(state, 'hold')).toEqual([]);
    expect(state).toMatchObject({ hold: T, piece: { kind: S } });
  });
});

describe('clearing rows', () => {
  it.each([
    [1, 1, 100],
    [2, 1, 300],
    [3, 1, 500],
    [4, 1, 800],
    [2, 3, 900],
    [4, 6, 4800],
  ])('%i rows at level %i pay %i', (rows, level, points) => {
    const state = runWith(I);
    Object.assign(state, { level, lines: (level - 1) * 10 });
    fill(state, rows, [9]);
    const events = barDown(state);
    expect(events).toContainEqual({
      type: 'clear',
      rows: Array.from({ length: rows }, (_, i) => ROWS - rows + i),
      points,
    });
    expect(state.score).toBe(points + 16 * RULES.hardPoint);
    expect(state.lines).toBe((level - 1) * 10 + rows);
    expect(typesOf(events).includes('batch')).toBe(rows === 4);
  });

  it('goes up a level every ten lines, paying the old rate for the rows that did it', () => {
    const state = runWith(I);
    state.lines = 9;
    fill(state, 2, [9]);
    const events = barDown(state);
    expect(events).toContainEqual({ type: 'level', level: 2 });
    expect(events).toContainEqual(expect.objectContaining({ type: 'clear', points: 300 }));
    expect(state).toMatchObject({ level: 2, lines: 11 });
  });

  it('pauses for 170 ms, ignores keys meanwhile, then drops the rows above', () => {
    const state = runWith(I, T);
    fill(state, 4, [9]);
    state.board[15 * COLS + 2] = S + 1;
    barDown(state);
    wait(state, 9);
    press(state, 'drop', 'hold', 'turn', 'left', 'down');
    expect(state).toMatchObject({ phase: 'clearing', hold: null, piece: { kind: I } });
    expect(cellAt(state.board, 0, 19)).not.toBe(0);
    const events = wait(state, 1);
    expect(events).toEqual([{ type: 'collapse', rows: [16, 17, 18, 19], clean: false }]);
    expect(state.board.filter((cell) => cell !== 0)).toEqual([S + 1]);
    expect(cellAt(state.board, 2, 19)).toBe(S + 1);
    expect(state).toMatchObject({ phase: 'falling', piece: { kind: T, y: -1 } });
  });

  it('takes out rows that are not next to each other', () => {
    const state = runWith(I);
    fill(state, 4, [9]);
    state.board[17 * COLS] = 0;
    barDown(state);
    wait(state, 11);
    expect(state.lines).toBe(3);
    expect(cellAt(state.board, 0, 19)).toBe(0);
    expect(cellAt(state.board, 1, 19)).not.toBe(0);
    expect(cellAt(state.board, 1, 18)).toBe(0);
  });

  it('reports an empty board', () => {
    const state = runWith(I);
    fill(state, 4, [9]);
    barDown(state);
    expect(wait(state, 11)).toContainEqual({ type: 'collapse', rows: [16, 17, 18, 19], clean: true });
  });

  it('counts clears in a row and starts over after a lock without one', () => {
    const state = runWith(I, I, O);
    fill(state, 8, [9]);
    barDown(state);
    wait(state, 11);
    barDown(state);
    expect(state.combo).toBe(2);
    wait(state, 11);
    expect(state.combo).toBe(2);
    press(state, 'drop');
    expect(state.combo).toBe(0);
  });
});

describe('danger', () => {
  it.each([
    [3, true],
    [4, false],
  ])('a block in row %i counts: %s', (row, danger) => {
    const state = runWith(O);
    state.board[row * COLS] = 1;
    press(state, 'drop');
    expect(state.danger).toBe(danger);
  });

  it('warns at once and then every 680 ms', () => {
    const state = runWith(O);
    state.board[0] = 1;
    expect(typesOf(press(state, 'drop'))).toEqual(['drop', 'lock', 'warning']);
    expect(typesOf(wait(state, 40))).not.toContain('warning');
    expect(typesOf(wait(state, 1))).toContain('warning');
  });
});

describe('the end', () => {
  it('comes when a piece locks above the board, and that piece is not stored', () => {
    const state = runWith(O);
    fill(state, 19, [0]);
    const board = [...state.board];
    expect(typesOf(press(state, 'drop'))).toEqual(['drop', 'over']);
    expect(state.phase).toBe('over');
    expect(state.board).toEqual(board);
  });

  it('comes when the next piece has no room', () => {
    const state = runWith(O, T);
    state.board[5] = 1;
    expect(typesOf(press(state, 'hold'))).toContain('over');
    expect(state.phase).toBe('over');
  });

  it('stops everything but the clock', () => {
    const state = runWith(O);
    fill(state, 19, [0]);
    press(state, 'drop');
    const before = structuredClone(state);
    wait(state, 100, { presses: ['left', 'turn', 'drop', 'hold'], left: true });
    expect(state).toEqual({ ...before, tick: before.tick + 100 });
  });
});

describe('a whole run', () => {
  it('is the same for the same seed and keys, and different for another seed', () => {
    const played = createState(5);
    const player = createPlayer();
    const keys: Action[][] = [];
    for (let i = 0; i < 1200; i++) {
      const action = player(played);
      keys.push(action ? [action] : []);
      press(played, ...(keys[i] ?? []));
    }
    const replay = (seed: number) => {
      const state = createState(seed);
      for (const presses of keys) press(state, ...presses);
      return state;
    };
    expect(played.lines).toBeGreaterThan(0);
    expect(replay(5)).toEqual(played);
    expect(replay(6).board).not.toEqual(played.board);
  });
});
