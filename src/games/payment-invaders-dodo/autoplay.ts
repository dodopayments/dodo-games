import { clamp } from '../../engine/math.ts';
import {
  type Controls,
  ENEMIES,
  type Enemy,
  FIELD,
  isBossWave,
  PICKUP,
  RULES,
  SHIP,
  SHOT,
  type State,
} from './sim.ts';

const REACH = FIELD.w - SHIP.w;
/** Extra room kept on both sides of the ship, because input always arrives a little late. */
const MARGIN = 9;
/** Steps looked ahead: a shot from the top row needs about eighty. */
const HORIZON = 84;
const SPOTS = Array.from({ length: 38 }, (_, i) => i * 20);

/** Steps until each shot that gets there would hit a ship that goes to `spot` and stays. */
function hits(state: State, spot: number): number[] {
  const { ship } = state;
  const found: number[] = [];
  for (const shot of state.shots) {
    const enter = Math.max(1, Math.ceil((SHIP.y - SHOT - shot.y) / shot.vy));
    const leave = Math.min(HORIZON, Math.floor((SHIP.y + SHIP.h - shot.y) / shot.vy));
    for (let t = enter; t <= leave; t++) {
      const x = ship.x + clamp(spot - ship.x, -RULES.shipSpeed * t, RULES.shipSpeed * t);
      const at = shot.x + shot.vx * t;
      if (at + SHOT > x - MARGIN && at < x + SHIP.w + MARGIN) {
        found.push(t);
        break;
      }
    }
  }
  return found.filter((t) => t > ship.safe);
}

/** Where to stand so that a laser fired now meets this invader, minus the bounce it may make on the way. */
function lead(state: State, enemy: Enemy): number {
  const { w, h } = ENEMIES[enemy.kind];
  const flight = Math.max(0, SHIP.y - enemy.y - h) / RULES.boltSpeed;
  const x = enemy.x + state.march.direction * state.march.speed * (flight + 6);
  return clamp(x, 0, FIELD.w - w) + (w - SHIP.w) / 2;
}

/** The invader worth going for: low ones first, then the least travel. Raised front shields can wait. */
function quarry(state: State): Enemy | undefined {
  const cost = (e: Enemy) =>
    Math.abs(lead(state, e) - state.ship.x) -
    e.y * 0.8 +
    (e.guarded ? 420 : 0) +
    (e.kind === 'boss' ? -260 : 0);
  return state.enemies.reduce<Enemy | undefined>(
    (best, e) => (best && cost(best) <= cost(e) ? best : e),
    undefined,
  );
}

/** How many invaders the five bolts of a spread fired from here would reach. */
function fan(state: State): number {
  const middle = state.ship.x + SHIP.w / 2;
  return [-0.46, -0.21, 0, 0.21, 0.46].filter((slope) =>
    state.enemies.some((e) => {
      if (slope === 0 && e.guarded) return false;
      const { w, h } = ENEMIES[e.kind];
      const x = middle + slope * (SHIP.y - e.y - h / 2) - state.march.direction * state.march.speed * 40;
      return x > e.x && x < e.x + w;
    }),
  ).length;
}

/**
 * Plays like a person who knows the game: dodge first, then catch power-ups, then line up a shot.
 * `from` and `to` keep the ship in one part of the field.
 */
export function autoplay(state: State, from = 0, to = REACH): Controls {
  const { ship } = state;
  const target = quarry(state);
  const falling = state.pickups.find((p) => p.y > 240 && p.y < SHIP.y + SHIP.h);
  const wanted = falling ? falling.x + (PICKUP - SHIP.w) / 2 : target ? lead(state, target) : REACH / 2;
  const goal = clamp(wanted, from, to);

  let best = goal;
  let lowest = Infinity;
  let soonest = Infinity;
  for (const spot of [goal, ship.x, ...SPOTS]) {
    if (spot < from || spot > to) continue;
    const danger = hits(state, spot);
    const cost = danger.length * 2000 + Math.abs(spot - goal) + Math.abs(spot - ship.x) * 0.1;
    if (cost >= lowest) continue;
    lowest = cost;
    best = spot;
    soonest = Math.min(Infinity, ...danger);
  }

  const reached = fan(state);
  const eager = isBossWave(state.wave) || state.spreadEnergy > 95 ? 2 : 3;
  const guards = state.enemies.length > 0 && state.enemies.every((e) => e.guarded);
  return {
    move: 0,
    target: best,
    fire: state.enemies.length > 0,
    spread: reached >= eager || (guards && reached > 0),
    shield: soonest < 14,
  };
}
