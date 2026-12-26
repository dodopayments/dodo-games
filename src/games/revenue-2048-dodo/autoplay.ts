import {
  CELLS,
  DIRECTIONS,
  type Direction,
  emptyCells,
  GRID,
  levelOf,
  RULES,
  slide,
  type Tile,
} from './sim.ts';

/** Rows and columns as lists of cells. */
const LINES = Array.from({ length: GRID * 2 }, (_, line) =>
  Array.from({ length: GRID }, (_, i) => (line < GRID ? line * GRID + i : i * GRID + line - GRID)),
);
/** Spawns looked at per move. Crowded boards have fewer empty cells, so they are searched in full. */
const SAMPLES = 6;

/** Likes space, tiles about to merge, and lines that climb towards one end, which keeps the tallest in a corner. */
function comfort(tiles: readonly Tile[]): number {
  const board = Array<number>(CELLS).fill(0);
  for (const tile of tiles) board[tile.cell] = levelOf(tile.value) + 1;
  let total = 0;
  for (const line of LINES) {
    let rising = 0;
    let falling = 0;
    total += 2000;
    for (let i = 0; i < GRID; i++) {
      const here = board[line[i] ?? 0] ?? 0;
      total += here === 0 ? 270 : -11 * here ** 3.5;
      if (i === 0) continue;
      const before = board[line[i - 1] ?? 0] ?? 0;
      if (here === before && here > 0) total += 700;
      if (here > before) falling += here ** 4 - before ** 4;
      else rising += before ** 4 - here ** 4;
    }
    total -= 47 * Math.min(rising, falling);
  }
  return total;
}

/** Average outcome over the tiles that may appear next. */
function outlook(tiles: Tile[], depth: number): number {
  if (depth === 0) return comfort(tiles);
  const empty = emptyCells(tiles);
  const stride = Math.max(1, Math.floor(empty.length / SAMPLES));
  let total = 0;
  let weight = 0;
  for (let i = 0; i < empty.length; i += stride) {
    for (const [value, odds] of [
      [1, RULES.oneOdds],
      [2, 1 - RULES.oneOdds],
    ] as const) {
      tiles.push({ id: 0, cell: empty[i] ?? 0, value });
      total += odds * (bestMove(tiles, depth - 1)?.worth ?? -400_000);
      weight += odds;
      tiles.pop();
    }
  }
  return total / weight;
}

function bestMove(tiles: readonly Tile[], depth: number): { direction: Direction; worth: number } | null {
  let best: { direction: Direction; worth: number } | null = null;
  for (const direction of DIRECTIONS) {
    const after = slide(tiles, direction);
    if (!after.changed) continue;
    const worth = outlook(after.tiles, depth);
    if (!best || worth > best.worth) best = { direction, worth };
  }
  return best;
}

/** Plays for a tidy board. Looks two moves ahead, or three when room is running out. */
export const autoplay = (tiles: readonly Tile[]): Direction =>
  bestMove(tiles, tiles.length < CELLS - 4 ? 1 : 2)?.direction ?? 'left';

/** Plays to run out of room: as few merges as possible, on the messiest board. */
export function giveUp(tiles: readonly Tile[]): Direction {
  let worst: { direction: Direction; worth: number } | null = null;
  for (const direction of DIRECTIONS) {
    const after = slide(tiles, direction);
    if (!after.changed) continue;
    const worth = after.merges.length * 20_000 + comfort(after.tiles);
    if (!worst || worth < worst.worth) worst = { direction, worth };
  }
  return worst?.direction ?? 'left';
}
