import {
  ahead,
  type Cell,
  type Item,
  inside,
  MOVES,
  RULES,
  type State,
  same,
  stepMs,
  type Turn,
} from './sim.ts';

const TURNS = Object.keys(MOVES) as Turn[];
/** What a step, a change of direction and a cell next to a void cost, so routes are short, straight and roomy. */
const COST = { step: 2, turn: 1, nearVoid: 3 };

const cellIndex = ({ x, y }: Cell) => y * RULES.grid + x;
const back = (turn: Turn): Turn => TURNS[TURNS.indexOf(turn) ^ 1] ?? turn;

interface Node {
  at: Cell;
  heading: Turn;
  steps: number;
  from: Node | null;
}

/** Cells a void covers or could reach by the time the head gets there after `steps` steps. */
function voidNear(state: State, at: Cell, steps: number, margin: number): boolean {
  const shieldedUntil = (state.shield * 1000) / stepMs(state.level) - 2;
  if (steps < shieldedUntil) return false;
  return state.voids.some((v) => {
    const dx = Math.abs(v.x - at.x);
    const dy = Math.abs(v.y - at.y);
    if (!v.heading) return dx + dy <= margin;
    const moves = Math.min(2, steps < v.wait ? 0 : 1 + Math.floor((steps - v.wait) / RULES.voidEvery));
    const sideways = MOVES[v.heading][0] !== 0;
    return (sideways ? dx : dy) <= moves + margin && (sideways ? dy : dx) <= margin;
  });
}

/** Cheapest way from the head to `goal`, knowing that every link of the chain moves on in time. */
function route(state: State, links: readonly Cell[], heading: Turn, goal: Cell): Turn[] | null {
  const [head] = links;
  if (!head) return null;
  const freeAt = new Map(links.map((link, i) => [cellIndex(link), links.length - i]));
  // Taking a payment on the way would make the chain longer than this search assumes.
  for (const item of [state.food, state.golden])
    if (item && !same(item, goal)) freeAt.set(cellIndex(item), Infinity);
  const seen = new Uint8Array(RULES.grid ** 2);
  const queue: Node[][] = [[{ at: head, heading, steps: 0, from: null }]];
  for (let cost = 0; cost < queue.length; cost++) {
    for (const node of queue[cost] ?? []) {
      if (node.steps > 0 && same(node.at, goal)) {
        const moves: Turn[] = [];
        for (let n: Node = node; n.from; n = n.from) moves.unshift(n.heading);
        return moves;
      }
      // Visiting each cell once also keeps a route from crossing itself.
      const id = cellIndex(node.at);
      if (seen[id]) continue;
      seen[id] = 1;
      const steps = node.steps + 1;
      for (const turn of TURNS) {
        if (turn === back(node.heading)) continue;
        const at = ahead(node.at, turn);
        if (!inside(at) || steps < (freeAt.get(cellIndex(at)) ?? 0) || voidNear(state, at, steps, 0))
          continue;
        const next =
          cost +
          COST.step +
          (turn === node.heading ? 0 : COST.turn) +
          (voidNear(state, at, steps, 1) ? COST.nearVoid : 0);
        queue[next] ??= [];
        queue[next].push({ at, heading: turn, steps, from: node });
      }
    }
  }
  return null;
}

/** The chain after these moves, one link longer when the last move takes a payment. */
function after(state: State, moves: Turn[], grows: boolean): { links: Cell[]; heading: Turn } {
  const links: Cell[] = [...state.links];
  for (const turn of moves) links.unshift(ahead(links[0] ?? state.links[0], turn));
  links.length = state.links.length + (grows ? 1 : 0);
  return { links, heading: moves.at(-1) ?? state.heading };
}

/** As long as the head can get back to its own tail, the chain can never box itself in. */
function wayOut(state: State, moves: Turn[], grows: boolean): Turn[] | null {
  const { links, heading } = after(state, moves, grows);
  const tail = links.at(-1);
  return tail ? route(state, links, heading, tail) : null;
}

/** The turns to press now: none to go straight on, two for a quick double turn. */
function presses(heading: Turn, moves: Turn[]): Turn[] {
  const [first, second] = moves;
  if (!first || first === heading) return [];
  return second && second !== first ? [first, second] : [first];
}

/** Heads for the best pickup it can reach without trapping itself, and follows its own tail otherwise. */
export function plan(state: State): Turn[] {
  const { heading, links, golden, shieldItem, food } = state;
  const to = (item: Item | null, seconds = Infinity) => {
    const moves = item && route(state, links, heading, item);
    if (!moves || (moves.length * stepMs(state.level)) / 1000 > seconds) return [];
    return wayOut(state, moves, item !== shieldItem) ? [moves] : [];
  };
  const errands = [...to(food), ...to(shieldItem)].sort((a, b) => a.length - b.length);
  const [best] = [...to(golden, (golden?.stay ?? 0) - 0.4), ...errands];
  if (best) return presses(heading, best);

  const options = TURNS.filter((turn) => turn !== back(heading)).flatMap((turn) => {
    const at = ahead(links[0], turn);
    const blocked = links.slice(0, -1).some((link) => same(link, at));
    if (!inside(at) || blocked || voidNear(state, at, 1, 0)) return [];
    return [{ turn, room: wayOut(state, [turn], false)?.length ?? 0 }];
  });
  options.sort((a, b) => b.room - a.room || Number(b.turn === heading) - Number(a.turn === heading));
  const [option] = options;
  return option ? presses(heading, [option.turn]) : [];
}

/** Plays behind the start menu. One decision per cell is plenty. */
export const autoplay = (state: State): Turn[] =>
  state.timer < 1000 / 60 && state.turns.length === 0 ? plan(state) : [];
