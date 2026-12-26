import { describe, expect, it } from 'vitest';
import { STEP } from '../../engine/loop.ts';
import {
  type CityEvent,
  type Command,
  createState,
  DIRECTIONS,
  type Direction,
  labelFor,
  RULES,
  type State,
  step,
} from './sim.ts';

const go = (direction: Direction): Command => ({ type: 'move', direction });
const keepGoing: Command = { type: 'keepGoing' };
const refund: Command = { type: 'refund' };

/** A run with this board, 0 for an empty cell. */
function on(rows: number[][], seed = 1): State {
  const state = createState(seed);
  state.tiles = rows.flat().flatMap((value, cell) => (value ? [{ id: cell + 100, cell, value }] : []));
  state.nextId = 200;
  return state;
}

const values = (state: State, skip = -1) => {
  const board = Array<number>(16).fill(0);
  for (const tile of state.tiles) if (tile.id !== skip) board[tile.cell] = tile.value;
  return [0, 4, 8, 12].map((row) => board.slice(row, row + 4));
};

const find = <T extends CityEvent['type']>(events: CityEvent[], type: T) =>
  events.find((event): event is Extract<CityEvent, { type: T }> => event.type === type);

/** Plays one move and returns the board without the new tile, so it does not depend on luck. */
function slid(state: State, direction: Direction): number[][] {
  const moved = find(step(state, [go(direction)]), 'moved');
  return values(state, moved?.spawned);
}

function wait(state: State, seconds: number): CityEvent[] {
  const events: CityEvent[] = [];
  for (let t = 0; t < seconds; t += STEP) events.push(...step(state, []));
  return events;
}

const EMPTY = [0, 0, 0, 0];
/** Full, and stuck unless one of the listed cells is changed. */
const stuck = () => [
  [1, 2, 1, 2],
  [2, 1, 2, 1],
  [1, 2, 1, 2],
  [2, 1, 2, 1],
];

describe('Revenue 2048 rules', () => {
  it('merges each tile once per move, starting at the side it moves towards', () => {
    expect(slid(on([[1, 1, 1, 1], EMPTY, EMPTY, EMPTY]), 'left')[0]).toEqual([2, 2, 0, 0]);
    expect(slid(on([[1, 1, 2, 4], EMPTY, EMPTY, EMPTY]), 'left')[0]).toEqual([2, 2, 4, 0]);
    expect(slid(on([[2, 0, 2, 4], EMPTY, EMPTY, EMPTY]), 'left')[0]).toEqual([4, 4, 0, 0]);
  });

  it.each([
    ['left', 0, [4, 2, 0, 0]],
    ['right', 0, [0, 0, 2, 4]],
    ['up', 1, [4, 2, 0, 0]],
    ['down', 1, [0, 0, 2, 4]],
  ] as const)('pairs three in a row from the far wall when moving %s', (direction, vertical, expected) => {
    const line = [2, 2, 0, 2];
    const rows = vertical ? line.map((v) => [0, v, 0, 0]) : [EMPTY, line, EMPTY, EMPTY];
    const after = slid(on(rows), direction);
    expect(vertical ? after.map((row) => row[1]) : after[1]).toEqual(expected);
  });

  it('keeps the tile nearest the wall and reports the one it swallowed', () => {
    const events = step(on([[0, 8, 0, 8], EMPTY, EMPTY, EMPTY]), [go('right')]);
    expect(find(events, 'moved')?.merges).toEqual([{ id: 103, eaten: 101, cell: 3, value: 16 }]);
  });

  it('scores the merged values, plus 25 x n x (n - 1) for n merges in one move', () => {
    const one = on([[8, 8, 0, 0], EMPTY, EMPTY, EMPTY]);
    expect(find(step(one, [go('left')]), 'combo')).toBeUndefined();
    expect(one.score).toBe(16);

    const three = on([[8, 8, 4, 4], [1, 1, 0, 0], EMPTY, EMPTY]);
    expect(find(step(three, [go('left')]), 'combo')).toEqual({ type: 'combo', merges: 3, bonus: 150 });
    expect(three.score).toBe(16 + 8 + 2 + 150);

    const eight = on(Array(4).fill([1, 1, 1, 1]));
    step(eight, [go('up')]);
    expect(eight.score).toBe(8 * 2 + 25 * 8 * 7);
  });

  it('leaves the board alone when nothing can move that way', () => {
    const state = on([[1, 2, 0, 0], [4, 0, 0, 0], EMPTY, EMPTY]);
    const before = structuredClone(state);
    expect(step(state, [go('left')])).toEqual([{ type: 'blocked', direction: 'left' }]);
    expect(state).toEqual({ ...before, tick: before.tick + 1 });
  });

  it('opens with two tiles and adds one per move, nine ones to every two', () => {
    let ones = 0;
    let twos = 0;
    const cells = new Set<number>();
    for (let seed = 0; seed < 1500; seed++) {
      const state = createState(seed);
      expect(state.tiles).toHaveLength(2);
      const board = on([[4, 0, 0, 0], EMPTY, EMPTY, EMPTY], seed);
      const id = find(step(board, [go('right')]), 'moved')?.spawned;
      expect(board.tiles).toHaveLength(2);
      const added = board.tiles.find((tile) => tile.id === id);
      if (added?.value === 1) ones++;
      if (added?.value === 2) twos++;
      cells.add(added?.cell ?? -1);
    }
    expect(ones + twos).toBe(1500);
    expect(ones / 1500).toBeGreaterThan(0.87);
    expect(ones / 1500).toBeLessThan(0.93);
    // Every cell but the one the tile slid into.
    expect([...cells].sort((a, b) => a - b)).toEqual([0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  });

  it('refunds one move per run: board, score and milestones', () => {
    const state = on([[32, 32, 0, 0], EMPTY, EMPTY, EMPTY]);
    expect(step(state, [refund])).toEqual([]);
    const board = values(state);
    expect(find(step(state, [go('left')]), 'milestone')?.value).toBe(64);
    expect(step(state, [refund])).toEqual([{ type: 'refund' }]);
    expect(values(state)).toEqual(board);
    expect(state.score).toBe(0);

    wait(state, 0.1);
    expect(find(step(state, [go('left')]), 'milestone')?.value).toBe(64);
    expect(step(state, [refund])).toEqual([]);
    expect(state.score).toBe(64);
  });

  it('celebrates 64, 512 and 2048 once each', () => {
    const state = on([
      [32, 32, 0, 0],
      [32, 32, 0, 0],
      [256, 256, 0, 0],
      [128, 128, 0, 0],
    ]);
    const milestones = step(state, [go('left')]).filter((event) => event.type === 'milestone');
    expect(milestones).toEqual([
      { type: 'milestone', value: 64, cell: 0 },
      { type: 'milestone', value: 512, cell: 8 },
    ]);
  });

  it('stops at the first 2048 until the player goes on, and never again after that', () => {
    const state = on([[1024, 1024, 0, 0], [1024, 1024, 0, 0], EMPTY, EMPTY]);
    step(state, [go('left')]);
    expect(state.phase).toBe('won');
    expect(step(state, [go('right'), refund, keepGoing])).toEqual([]);
    expect(wait(state, RULES.winDelay)).toEqual([{ type: 'won' }]);
    const board = values(state);
    step(state, [go('right')]);
    expect(values(state)).toEqual(board);

    step(state, [keepGoing]);
    expect(state.phase).toBe('play');
    step(state, [refund]);
    step(state, [go('left')]);
    expect(state.phase).toBe('play');
    wait(state, 0.1);
    step(state, [go('up')]);
    expect(state.tiles.some((tile) => tile.value === 4096)).toBe(true);
    expect(state.phase).toBe('play');
  });

  it('ends when the board is full and no neighbours match, even with a refund left', () => {
    const rows = stuck();
    rows[0] = [4, 4, 16, 8];
    rows[1] = [32, 1, 2, 64];
    const state = on(rows);
    const events = step(state, [go('right')]);
    expect(state.tiles).toHaveLength(16);
    expect(find(events, 'over')).toBeDefined();
    expect(state.phase).toBe('over');
    expect(state.refunds).toBe(1);
    expect(step(state, [refund, go('left')])).toEqual([]);
  });

  it('plays on when the board is full but two neighbours match', () => {
    const rows = stuck();
    rows[0] = [4, 4, 8, 16];
    rows[3] = [2, 1, 64, 64];
    const state = on(rows);
    step(state, [go('left')]);
    expect(state.phase).toBe('play');
    const full = on([[8, 8, 1, 2], ...stuck().slice(1)]);
    expect(find(step(full, [go('up')]), 'blocked')).toBeDefined();
    expect(full.phase).toBe('play');
  });

  it('keeps one move made during a slide, and lets a newer one replace it', () => {
    const state = on([[1, 0, 0, 0], EMPTY, EMPTY, EMPTY]);
    expect(step(state, [go('right'), go('left'), go('down')])).toHaveLength(1);
    const events = wait(state, 0.2);
    expect(events.map((event) => event.type === 'moved' && event.direction)).toEqual(['down']);
  });

  it('names every tile the board can hold', () => {
    const names = Array.from({ length: 17 }, (_, level) => labelFor(2 ** level));
    expect(names.slice(0, 12)).toEqual([
      '$1',
      '$5',
      '$25',
      '$100',
      '$250',
      '$500',
      '$1K',
      '$10K',
      '$100K',
      '$1M',
      '$100M',
      '$1B',
    ]);
    expect(names.slice(12)).toEqual(['$2B', '$4B', '$8B', '$16B', '$32B']);
  });

  it('gives the same run for the same seed and moves', () => {
    const play = (seed: number) => {
      const state = createState(seed);
      for (let i = 0; i < 400; i++) {
        step(state, i % 5 ? [] : [go(DIRECTIONS[i % 4] ?? 'left')]);
      }
      return state;
    };
    expect(play(5)).toEqual(play(5));
    expect(play(5).tiles).not.toEqual(play(6).tiles);
  });
});
