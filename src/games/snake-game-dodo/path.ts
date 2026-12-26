import { clamp, lerp } from '../../engine/math.ts';
import { cellX, cellZ } from './ground.ts';
import { type Cell, IMPACT, type State, stepMs } from './sim.ts';

/**
 * How far before and after the middle of a cell a turn starts and ends. The picture runs this far behind the
 * rules, so a turn is always known before the head reaches it and nothing ever has to cut a corner.
 */
export const BEND = 0.42;

export interface Spot {
  x: number;
  z: number;
  /** Direction of travel, as an angle around y. 0 faces +x. */
  turn: number;
}

/** The way the chain has come: the cells behind the head, plus the one ahead when it is about to crash. */
export interface Trail {
  cells: Cell[];
  /** Distance of the head from the first cell, in cells. Each link sits one further back. */
  head: number;
  /** 0 to 1 through the current grid step. A little below 0 while blending across a step. */
  progress: number;
}

/** Cells travelled, counting the part of the current one. */
const travelled = (state: State) => state.steps + state.timer / stepMs(state.level);

export function trailOf(prev: State, curr: State, alpha: number): Trail {
  const progress = lerp(travelled(prev), travelled(curr), alpha) - curr.steps;
  const cells: Cell[] = [...curr.links, ...curr.trail];
  if (!curr.death) return { cells, head: 1 - progress + BEND, progress };
  const { cause } = curr.death;
  const reach = cause === 'void' ? 1 + BEND : BEND + 0.12;
  const lunge = clamp(lerp(prev.deadFor, curr.deadFor, alpha) / IMPACT[cause], 0, 1);
  return { cells: [curr.death, ...cells], head: 1 + BEND - reach * lunge, progress: 1 };
}

/** Distance of link `i` from the first cell. A new last link stays put while the others move on. */
export function linkDistance(state: State, trail: Trail, i: number): number {
  const last = i === state.links.length - 1;
  return last && state.grew && !state.death ? i + BEND : trail.head + i;
}

/** Point `distance` cells back along the trail, with every corner rounded into a quarter circle. */
export function pointOn({ cells }: Trail, distance: number, out: Spot): Spot {
  const k = clamp(Math.round(distance), 0, cells.length - 1);
  const s = k - distance;
  const here = cells[k];
  const next = cells[k - 1];
  const before = cells[k + 1];
  if (!here) return out;
  let inX = before ? here.x - before.x : next ? next.x - here.x : 1;
  let inZ = before ? here.y - before.y : next ? next.y - here.y : 0;
  let outX = next ? next.x - here.x : inX;
  let outZ = next ? next.y - here.y : inZ;
  if (s <= -BEND) [outX, outZ] = [inX, inZ];
  else if (s >= BEND) [inX, inZ] = [outX, outZ];
  const x = cellX(here.x);
  const z = cellZ(here.y);
  if (inX === outX && inZ === outZ) {
    out.x = x + inX * s;
    out.z = z + inZ * s;
    out.turn = Math.atan2(-inZ, inX);
    return out;
  }
  const angle = ((s + BEND) / (2 * BEND)) * (Math.PI / 2);
  const along = Math.sin(angle);
  const across = Math.cos(angle);
  out.x = x + (outX - inX) * BEND - outX * BEND * across + inX * BEND * along;
  out.z = z + (outZ - inZ) * BEND - outZ * BEND * across + inZ * BEND * along;
  out.turn = Math.atan2(-(inZ * across + outZ * along), inX * across + outX * along);
  return out;
}
