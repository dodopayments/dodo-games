import { clamp } from '../../engine/math.ts';
import {
  type Controls,
  type Enemy,
  fireCooldown,
  RULES,
  type Shot,
  type State,
  type UpgradeKey,
} from './sim.ts';

export interface Plan {
  /** Where the ship should be, in world units. */
  x: number;
  y: number;
  /** Something is about to hit and there is no time left to move away. */
  shield: boolean;
}

const LANES = 25;
const LOOK_AHEAD = 1.5;
const LOOK_STEP = 0.06;
/** Extra room kept around the ship, in world units. */
const MARGIN = 0.16;

export const IDLE: Controls = {
  x: 0,
  y: 0,
  aim: null,
  fire: false,
  presses: 0,
  shield: false,
  toggleAuto: false,
  pick: null,
};

const heightAt = (enemy: Enemy, t: number, lane: number) => {
  if (enemy.pattern === 'straight') return enemy.y;
  if (enemy.pattern === 'dive') return enemy.y + (lane - enemy.y) * (1 - Math.exp(-1.4 * t));
  return enemy.baseY - Math.sin((enemy.age + t) * enemy.freq) * enemy.sway;
};

/** Seconds until something hits a ship that heads for `lane` now, or Infinity. */
function contactIn(state: State, lane: number, enemies: Enemy[], shots: Shot[]): number {
  const { ship, field } = state;
  const climb = RULES.shipSpeedY * field.h;
  const halfW = ship.w / 2 + MARGIN;
  const halfH = ship.h / 2 + MARGIN;
  for (let t = 0; t <= LOOK_AHEAD; t += LOOK_STEP) {
    const y = ship.y + clamp(lane - ship.y, -climb * t, climb * t);
    const near = (px: number, py: number, half: number) =>
      Math.abs(px - ship.x) < half + halfW && Math.abs(py - y) < half + halfH;
    for (const enemy of enemies) {
      if (near(enemy.x + enemy.vx * t, heightAt(enemy, t, y), enemy.size / 2)) return t;
    }
    for (const shot of shots) if (near(shot.x + shot.vx * t, shot.y + shot.vy * t, shot.r)) return t;
  }
  return Infinity;
}

/** The height worth shooting at: the boss, or the enemy that needs dealing with first. */
function target(state: State): number {
  const { boss, ship, field, enemies } = state;
  const flight = (x: number, vx: number) => (x - ship.x) / (RULES.boltSpeed * field.w - vx);
  if (boss) {
    const t = boss.age + flight(boss.x, 0);
    return boss.entered ? field.h / 2 - Math.sin(t * 0.9) * field.h * 0.3 : boss.y;
  }
  let goal = field.h / 2;
  let soonest = Infinity;
  for (const enemy of enemies) {
    if (enemy.x < ship.x + ship.w) continue;
    const y = heightAt(enemy, flight(enemy.x, enemy.vx) + 0.05, ship.y);
    const urgency = (enemy.x - ship.x) / -enemy.vx + Math.abs(y - ship.y) / (field.h * 0.6);
    if (urgency >= soonest) continue;
    soonest = urgency;
    goal = y;
  }
  return goal;
}

/** Lines up with a target while keeping out of the way of everything that cannot be shot down in time. */
export function plan(state: State): Plan {
  const { ship, field, levels } = state;
  const goal = target(state);
  const cooldown = fireCooldown(levels.firerate);
  const threats = state.enemies.filter((enemy) => {
    const arrives = (enemy.x - ship.x - ship.w) / -enemy.vx;
    const falls = enemy.hp * cooldown + (enemy.x - ship.x) / (RULES.boltSpeed * field.w);
    return arrives > -0.8 && arrives < falls + 0.35;
  });
  let best = ship.y;
  let lowest = Infinity;
  let contact = Infinity;
  for (let i = 0; i < LANES; i++) {
    const lane = ship.h + ((field.h - ship.h) * i) / (LANES - 1);
    const hitIn = contactIn(state, lane, threats, state.shots);
    const danger = hitIn === Infinity ? 0 : 40 * (2 - hitIn);
    const cost = danger + Math.abs(lane - goal) + Math.abs(lane - ship.y) * 0.12;
    if (cost >= lowest) continue;
    lowest = cost;
    best = lane;
    contact = hitIn;
  }
  // Between two lanes the exact height is better, when it is just as safe.
  if (Math.abs(best - goal) < field.h / LANES) best = clamp(goal, ship.h, field.h);
  const busy = state.enemies.some((enemy) => enemy.x < field.w * 0.75);
  const ahead = state.boss || busy ? 0.13 : 0.24;
  return { x: field.w * ahead, y: best, shield: contact < 0.24 && canShield(state) };
}

const canShield = (state: State) => state.shield >= RULES.shieldCost && state.shieldFor === 0;

/** Keeps the three upgrades level, starting with more bolts. */
export function chooseUpgrade({ levels }: State): UpgradeKey {
  const order: UpgradeKey[] = ['spread', 'firerate', 'shield'];
  return order.reduce((a, b) => (levels[b] < levels[a] ? b : a));
}

const toward = (from: number, to: number, slack: number) =>
  Math.abs(to - from) < slack ? 0 : Math.sign(to - from);

/** Plays with the same controls a person has. */
export function autoplay(state: State): Controls {
  if (state.phase === 'upgrade') return { ...IDLE, pick: chooseUpgrade(state) };
  const { x, y, shield } = plan(state);
  const { ship } = state;
  return { ...IDLE, x: toward(ship.x, x, 0.25), y: toward(ship.y, y, 0.14), fire: true, shield };
}

/** Flies into things on purpose, to end a run. */
export function crashCourse(state: State): Plan {
  const { ship, field } = state;
  const ahead = state.enemies.filter((enemy) => enemy.x > ship.x);
  const next = ahead.reduce<Enemy | null>((a, b) => (a && a.x < b.x ? a : b), null);
  const x = field.w * 0.45;
  if (!next) return { x, y: ship.y, shield: false };
  return { x, y: heightAt(next, Math.max(0, (next.x - ship.x) / -next.vx), ship.y), shield: false };
}
