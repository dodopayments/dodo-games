import { clamp } from '../../engine/math.ts';
import { chance, createRng, int, type Rng } from '../../engine/rng.ts';

/** The original's field. Everything in here is in its pixels, by top left corner, and per step of 1/60 s. */
export const FIELD = { w: 800, h: 600 } as const;
export const SHIP = { w: 60, h: 40, y: 520 } as const;
export const BOLT = { w: 6, h: 20 } as const;
export const SPREAD_BOLT = { w: 8, h: 15 } as const;
export const SHOT = 8;
export const PICKUP = 30;

export const RULES = {
  lives: 3,
  maxLives: 5,
  shipSpeed: 6,
  safeSteps: 120,
  boltSpeed: 12,
  boltEvery: 12,
  spreadCost: 25,
  spreadEvery: 30,
  spreadRegen: 0.1,
  shieldCost: 30,
  shieldSteps: 180,
  shieldRegen: 0.05,
  comboStep: 0.1,
  comboMax: 5,
  comboHold: 120,
  comboDecay: 0.01,
  /** Bolts with at least this much sideways speed get round a raised front shield. */
  flank: 1.6,
  guardUp: 240,
  guardDown: 80,
  /** How long before it drops a front shield starts to flicker. */
  guardWarning: 40,
  drop: 15,
  pickupChance: 0.1,
  pickupSpeed: 2,
  bossEvery: 5,
  /** The boss shows an attack this long before it fires. */
  bossTell: 30,
} as const;

const SPREAD_DEGREES = [-30, -15, 0, 15, 30];

export type EnemyKind = 'chargeback' | 'fraudster' | 'bug' | 'shielded' | 'boss';

export const ENEMIES: Record<
  EnemyKind,
  { w: number; h: number; health: number; score: number; fires: number }
> = {
  chargeback: { w: 40, h: 35, health: 1, score: 100, fires: 0.002 },
  fraudster: { w: 45, h: 40, health: 2, score: 250, fires: 0.004 },
  bug: { w: 35, h: 30, health: 1, score: 150, fires: 0.003 },
  shielded: { w: 48, h: 42, health: 3, score: 350, fires: 0.005 },
  boss: { w: 100, h: 80, health: 38, score: 5000, fires: 0.014 },
};

export const PICKUPS = ['ssl', 'encryption', 'compliance', 'life'] as const;
export type PickupKind = (typeof PICKUPS)[number];

export const ACHIEVEMENTS = {
  firstBlood: (s: State) => s.kills.chargebacks + s.kills.fraudsters + s.kills.bugs > 0,
  fraudHunter: (s: State) => s.kills.fraudsters >= 10,
  bossSlayer: (s: State) => s.kills.bosses >= 1,
  comboMaster: (s: State) => s.combo >= RULES.comboMax,
  wave10: (s: State) => s.wave >= 10,
  score10k: (s: State) => s.score >= 10_000,
} as const;
export type Achievement = keyof typeof ACHIEVEMENTS;
const ACHIEVEMENT_IDS = Object.keys(ACHIEVEMENTS) as Achievement[];

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  health: number;
  /** Front shield of a shielded fraudster, and the steps until it flips. */
  guarded: boolean;
  guardLeft: number;
  /** Steps left on each attack a boss has announced. */
  charges: number[];
}

export interface Bolt {
  id: number;
  spread: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface Shot {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface Pickup {
  id: number;
  kind: PickupKind;
  x: number;
  y: number;
}

export interface State {
  tick: number;
  rng: Rng;
  phase: 'play' | 'over';
  score: number;
  wave: number;
  lives: number;
  combo: number;
  comboLeft: number;
  shieldEnergy: number;
  spreadEnergy: number;
  /** Steps left on the raised shield. */
  shieldLeft: number;
  kills: { chargebacks: number; fraudsters: number; bugs: number; bosses: number };
  unlocked: Achievement[];
  /** The whole formation moves as one. */
  march: { direction: 1 | -1; speed: number };
  nextId: number;
  ship: { x: number; boltIn: number; spreadIn: number; safe: number };
  enemies: Enemy[];
  bolts: Bolt[];
  shots: Shot[];
  pickups: Pickup[];
}

export interface Controls {
  /** -1, 0 or 1 from the keys. */
  move: number;
  /** Where a finger or mouse wants the left edge of the ship. Keys win over it. */
  target: number | null;
  fire: boolean;
  spread: boolean;
  shield: boolean;
}

/** `x` and `y` are middles, in field pixels. */
export type InvaderEvent =
  | { type: 'fire' }
  | { type: 'spread' }
  | { type: 'shield' }
  | { type: 'absorb'; x: number; y: number }
  | { type: 'guard'; id: number; x: number; y: number }
  | { type: 'graze'; id: number; kind: EnemyKind; x: number; y: number }
  | { type: 'kill'; enemy: Enemy; x: number; y: number; points: number }
  | { type: 'shoot'; kind: EnemyKind; x: number; y: number }
  | { type: 'charge' }
  | { type: 'march' }
  | { type: 'drop' }
  | { type: 'hurt' }
  | { type: 'breach'; x: number; y: number }
  | { type: 'pickup'; kind: PickupKind }
  | { type: 'wave' }
  | { type: 'achievement'; id: Achievement };

export const isBossWave = (wave: number) => wave % RULES.bossEvery === 0;
export const marchSpeed = (wave: number) => (wave === 1 ? 1 : 1 + wave * 0.1);
/** Footsteps of the formation so far. They come faster as the formation speeds up. */
export const marchBeat = (state: State) => (state.tick * state.march.speed) / 30;
export const waveSize = (wave: number) => ({
  rows: Math.min(3 + Math.floor(wave / 3), 6),
  cols: Math.min(6 + Math.floor(wave / 2), 10),
});

export function createState(seed: number): State {
  const state: State = {
    tick: 0,
    rng: createRng(seed),
    phase: 'play',
    score: 0,
    wave: 1,
    lives: RULES.lives,
    combo: 1,
    comboLeft: 0,
    shieldEnergy: 100,
    spreadEnergy: 100,
    shieldLeft: 0,
    kills: { chargebacks: 0, fraudsters: 0, bugs: 0, bosses: 0 },
    unlocked: [],
    march: { direction: 1, speed: marchSpeed(1) },
    nextId: 1,
    ship: { x: (FIELD.w - SHIP.w) / 2, boltIn: 0, spreadIn: 0, safe: 0 },
    enemies: [],
    bolts: [],
    shots: [],
    pickups: [],
  };
  spawnWave(state);
  return state;
}

export function step(state: State, input: Controls): InvaderEvent[] {
  const events: InvaderEvent[] = [];
  const beat = Math.floor(marchBeat(state));
  state.tick++;
  if (state.phase === 'over') return events;
  if (Math.floor(marchBeat(state)) !== beat) events.push({ type: 'march' });
  moveShip(state, input);
  useWeapons(state, input, events);
  recharge(state);
  moveBolts(state);
  moveEnemies(state, events);
  for (const pickup of state.pickups) pickup.y += RULES.pickupSpeed;
  state.pickups = state.pickups.filter((p) => p.y < FIELD.h + 50);
  hitEnemies(state, events);
  if (!survives(state, events)) return events;
  collect(state, events);
  if (state.enemies.length === 0) {
    state.wave++;
    state.march.speed = marchSpeed(state.wave);
    spawnWave(state);
    events.push({ type: 'wave' });
  }
  return events;
}

function moveShip(state: State, input: Controls): void {
  const { ship } = state;
  if (input.move !== 0) ship.x += Math.sign(input.move) * RULES.shipSpeed;
  else if (input.target !== null) {
    ship.x += clamp(input.target - ship.x, -RULES.shipSpeed, RULES.shipSpeed);
  }
  ship.x = clamp(ship.x, 0, FIELD.w - SHIP.w);
  if (ship.boltIn > 0) ship.boltIn--;
  if (ship.spreadIn > 0) ship.spreadIn--;
  if (ship.safe > 0) ship.safe--;
}

function useWeapons(state: State, input: Controls, events: InvaderEvent[]): void {
  const { ship } = state;
  const nose = { x: ship.x + SHIP.w / 2 - BOLT.w / 2, y: SHIP.y };
  if (input.fire && ship.boltIn <= 0) {
    ship.boltIn = RULES.boltEvery;
    state.bolts.push({ id: state.nextId++, spread: false, ...nose, vx: 0, vy: -RULES.boltSpeed });
    events.push({ type: 'fire' });
  }
  if (input.spread && ship.spreadIn <= 0 && state.spreadEnergy >= RULES.spreadCost) {
    ship.spreadIn = RULES.spreadEvery;
    state.spreadEnergy -= RULES.spreadCost;
    for (const degrees of SPREAD_DEGREES) {
      const angle = (degrees * Math.PI) / 180;
      const [vx, vy] = [Math.sin(angle) * 8, Math.cos(angle) * -10];
      state.bolts.push({ id: state.nextId++, spread: true, ...nose, vx, vy });
    }
    events.push({ type: 'spread' });
  }
  if (input.shield && state.shieldLeft <= 0 && state.shieldEnergy >= RULES.shieldCost) {
    state.shieldLeft = RULES.shieldSteps;
    state.shieldEnergy -= RULES.shieldCost;
    events.push({ type: 'shield' });
  }
}

function recharge(state: State): void {
  if (state.shieldLeft > 0) state.shieldLeft--;
  state.shieldEnergy = Math.min(100, state.shieldEnergy + RULES.shieldRegen);
  state.spreadEnergy = Math.min(100, state.spreadEnergy + RULES.spreadRegen);
  if (state.comboLeft > 0) state.comboLeft--;
  else state.combo = Math.max(1, state.combo - RULES.comboDecay);
}

function moveBolts(state: State): void {
  for (const bolt of [...state.bolts, ...state.shots]) {
    bolt.x += bolt.vx;
    bolt.y += bolt.vy;
  }
  state.bolts = state.bolts.filter((b) => b.y > -50 && b.y < FIELD.h + 50 && b.x > -50 && b.x < FIELD.w + 50);
  state.shots = state.shots.filter((s) => s.y < FIELD.h + 50);
}

function moveEnemies(state: State, events: InvaderEvent[]): void {
  const { march, rng } = state;
  let atEdge = false;
  for (const enemy of state.enemies) {
    const { w, fires } = ENEMIES[enemy.kind];
    enemy.x += march.direction * march.speed;
    if (enemy.kind === 'shielded' && --enemy.guardLeft <= 0) {
      enemy.guarded = !enemy.guarded;
      enemy.guardLeft = enemy.guarded ? RULES.guardUp : RULES.guardDown;
    }
    const wantsToFire = chance(rng, fires);
    if (enemy.kind === 'boss') {
      bossAttack(state, enemy, wantsToFire, events);
    } else if (wantsToFire) {
      shoot(state, enemy, 0, 0, 5);
      events.push({ type: 'shoot', kind: enemy.kind, ...muzzle(enemy) });
    }
    if (enemy.x <= 0 || enemy.x + w >= FIELD.w) atEdge = true;
  }
  if (!atEdge) return;
  march.direction = march.direction === 1 ? -1 : 1;
  for (const enemy of state.enemies) enemy.y += RULES.drop;
  events.push({ type: 'drop' });
}

/** Every attack is announced first, so the rate of fire is the original's, only half a second late. */
function bossAttack(state: State, boss: Enemy, announce: boolean, events: InvaderEvent[]): void {
  boss.charges = boss.charges.map((left) => left - 1);
  if (boss.charges[0] === 0) {
    boss.charges.shift();
    for (const side of [-1, 0, 1]) shoot(state, boss, side * 22, side * 0.8, 4);
    events.push({ type: 'shoot', kind: 'boss', ...muzzle(boss) });
  }
  if (!announce) return;
  boss.charges.push(RULES.bossTell);
  events.push({ type: 'charge' });
}

const muzzle = ({ kind, x, y }: Enemy) => ({ x: x + ENEMIES[kind].w / 2, y: y + ENEMIES[kind].h });

function shoot(state: State, enemy: Enemy, aside: number, vx: number, vy: number): void {
  const { x, y } = muzzle(enemy);
  state.shots.push({ id: state.nextId++, x: x - SHOT / 2 + aside, y, vx, vy });
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

const shipBox = (state: State): Box => ({ x: state.ship.x, y: SHIP.y, w: SHIP.w, h: SHIP.h });

/** Ranks are listed from the top, so the last match is the invader nearest the ship. */
function hitEnemies(state: State, events: InvaderEvent[]): void {
  state.bolts = state.bolts.filter((bolt) => {
    const box = { x: bolt.x, y: bolt.y, ...(bolt.spread ? SPREAD_BOLT : BOLT) };
    const enemy = state.enemies.findLast((e) => {
      const { w, h } = ENEMIES[e.kind];
      return overlaps(box, { x: e.x, y: e.y, w, h });
    });
    if (!enemy) return true;
    const at = muzzle(enemy);
    if (enemy.guarded && Math.abs(bolt.vx) < RULES.flank) {
      events.push({ type: 'guard', id: enemy.id, ...at });
      return false;
    }
    enemy.health--;
    if (enemy.health <= 0) kill(state, enemy, events);
    else events.push({ type: 'graze', id: enemy.id, kind: enemy.kind, ...at });
    return false;
  });
}

function kill(state: State, enemy: Enemy, events: InvaderEvent[]): void {
  const { kills, rng } = state;
  const { w, h, score } = ENEMIES[enemy.kind];
  const points = Math.floor(score * state.combo);
  state.score += points;
  state.comboLeft = RULES.comboHold;
  state.combo = Math.min(state.combo + RULES.comboStep, RULES.comboMax);
  state.enemies = state.enemies.filter((e) => e !== enemy);
  if (enemy.kind === 'chargeback') kills.chargebacks++;
  else if (enemy.kind === 'bug') kills.bugs++;
  else if (enemy.kind === 'boss') kills.bosses++;
  else kills.fraudsters++;
  if (chance(rng, RULES.pickupChance) || enemy.kind === 'boss') {
    const kind = PICKUPS[int(rng, PICKUPS.length)] ?? 'ssl';
    state.pickups.push({ id: state.nextId++, kind, x: enemy.x, y: enemy.y });
  }
  events.push({ type: 'kill', enemy, x: enemy.x + w / 2, y: enemy.y + h / 2, points });
  for (const id of ACHIEVEMENT_IDS) {
    if (state.unlocked.includes(id) || !ACHIEVEMENTS[id](state)) continue;
    state.unlocked.push(id);
    events.push({ type: 'achievement', id });
  }
}

function survives(state: State, events: InvaderEvent[]): boolean {
  const { ship } = state;
  const box = shipBox(state);
  state.shots = state.shots.filter((shot) => {
    if (ship.safe > 0 || !overlaps({ x: shot.x, y: shot.y, w: SHOT, h: SHOT }, box)) return true;
    if (state.shieldLeft > 0) {
      events.push({ type: 'absorb', x: shot.x + SHOT / 2, y: shot.y + SHOT / 2 });
      return false;
    }
    state.lives--;
    state.combo = 1;
    ship.safe = RULES.safeSteps;
    events.push({ type: 'hurt' });
    return false;
  });
  const breach = state.enemies.find((e) => e.y + ENEMIES[e.kind].h >= SHIP.y);
  if (breach && state.lives > 0) {
    state.lives = 0;
    events.push({ type: 'breach', ...muzzle(breach) });
  }
  if (state.lives <= 0) state.phase = 'over';
  return state.lives > 0;
}

function collect(state: State, events: InvaderEvent[]): void {
  const box = shipBox(state);
  state.pickups = state.pickups.filter((pickup) => {
    if (!overlaps({ x: pickup.x, y: pickup.y, w: PICKUP, h: PICKUP }, box)) return true;
    if (pickup.kind === 'ssl') state.shieldEnergy = Math.min(100, state.shieldEnergy + 50);
    else if (pickup.kind === 'encryption') {
      state.ship.boltIn = 0;
      state.spreadEnergy = Math.min(100, state.spreadEnergy + 40);
    } else if (pickup.kind === 'compliance') state.combo = Math.min(RULES.comboMax, state.combo + 1);
    else state.lives = Math.min(RULES.maxLives, state.lives + 1);
    events.push({ type: 'pickup', kind: pickup.kind });
    return false;
  });
}

function addEnemy(state: State, kind: EnemyKind, x: number, y: number): void {
  const { health } = ENEMIES[kind];
  const guarded = kind === 'shielded';
  const guardLeft = guarded ? RULES.guardUp : 0;
  state.enemies.push({ id: state.nextId++, kind, x, y, health, guarded, guardLeft, charges: [] });
}

function spawnWave(state: State): void {
  const { wave, rng } = state;
  if (isBossWave(wave)) {
    addEnemy(state, 'boss', FIELD.w / 2 - ENEMIES.boss.w / 2, 50);
    const minions = Math.min(wave / RULES.bossEvery, 3);
    for (let i = 0; i < minions; i++) addEnemy(state, 'fraudster', 120 + i * 180, 160);
    return;
  }
  const { rows, cols } = waveSize(wave);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      let kind: EnemyKind = 'chargeback';
      if (row === 0) kind = wave >= 3 && col % 2 === 0 ? 'shielded' : 'fraudster';
      else if (row === 1 && chance(rng, 0.5)) kind = 'bug';
      addEnemy(state, kind, 80 + col * 65, 50 + row * 50);
    }
  }
}
