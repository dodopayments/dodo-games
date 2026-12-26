import type { Field } from '../../engine/field.ts';
import { STEP } from '../../engine/loop.ts';
import { clamp } from '../../engine/math.ts';
import { chance, createRng, pick, type Rng, random, range } from '../../engine/rng.ts';

/** World units: the field is `FIELD_H` tall, x runs right and y runs up from its bottom left corner. */
export const FIELD_H = 10;
/** One pixel of the original, whose sizes are taken at a window 800 px high. */
const PX = FIELD_H / 800;

/** Speeds are fractions of the field width or height per second. */
export const RULES = {
  hull: 100,
  shipSpeedX: 0.72,
  shipSpeedY: 0.9,
  /** The ship keeps to this much of the field, counted from the left. */
  shipReach: 0.62,
  /** How quickly the ship closes in on a finger, per second. */
  shipFollow: 16,
  boltSpeed: 1.15,
  boltFan: 0.12,
  fireEvery: 0.3,
  shieldCost: 50,
  invulnerable: 0.9,
  maxLevel: 6,
  maxCombo: 9,
  waveBonus: 250,
  bossEvery: 5,
  bossPoints: 2000,
  bossDamage: 20,
  bossShotSpeed: 0.52,
  bossFan: 0.16,
  telegraph: 0.85,
  /** Pause between the last kill and the upgrade panel, so the wave bonus can be read. */
  offerDelay: 0.9,
} as const;

export type EnemyKind = 'comet' | 'phantom' | 'drone';
export type Pattern = 'straight' | 'sine' | 'dive' | 'formation';
export type UpgradeKey = 'firerate' | 'spread' | 'shield';
export type Levels = Record<UpgradeKey, number>;

interface EnemyRules {
  /** Share of the field's shorter side, then the limits in original pixels. */
  size: [number, number, number];
  hp: number;
  points: number;
  speed: number;
  /** Speed added per wave. */
  ramp: number;
  /** Range of the sway frequency, in radians per second. */
  freq: [number, number];
  /** Sway height as a share of the field. */
  sway: number;
  damage: number;
}

export const ENEMIES: Record<EnemyKind, EnemyRules> = {
  comet: {
    size: [0.06, 22, 46],
    hp: 1,
    points: 120,
    speed: 0.26,
    ramp: 0.02,
    freq: [3, 5],
    sway: 0.06,
    damage: 22,
  },
  phantom: {
    size: [0.07, 26, 52],
    hp: 3,
    points: 300,
    speed: 0.16,
    ramp: 0.012,
    freq: [2, 3.5],
    sway: 0.05,
    damage: 28,
  },
  drone: {
    size: [0.05, 18, 40],
    hp: 1,
    points: 60,
    speed: 0.2,
    ramp: 0.02,
    freq: [4, 7],
    sway: 0.08,
    damage: 16,
  },
};

const PATTERNS: Record<EnemyKind, Pattern[]> = {
  comet: ['straight', 'sine'],
  phantom: ['dive', 'sine'],
  drone: ['sine', 'formation'],
};

const WAVES = [
  'Chargeback Skirmish',
  'Bug Swarm',
  'Phantom Flotilla',
  'Mixed Threats',
  'Fraud Armada',
  'Drone Blitz',
  'Chargeback Storm',
  'Deep Space Audit',
];
export const BOSSES = ['Chargeback Titan', 'Fraud Overlord', 'Botnet Leviathan', 'Downtime Kraken'] as const;

/** Positions are centres. */
export interface Enemy {
  id: number;
  kind: EnemyKind;
  pattern: Pattern;
  x: number;
  y: number;
  /** Height it sways around. */
  baseY: number;
  /** Seconds since it appeared. */
  age: number;
  size: number;
  hp: number;
  vx: number;
  freq: number;
  sway: number;
  /** Seconds left of the white blink after a hit. */
  flash: number;
}

/** A shot from either side. */
export interface Shot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
}

export interface Boss {
  /** Index into `BOSSES`. */
  kind: number;
  x: number;
  y: number;
  size: number;
  hp: number;
  maxHp: number;
  /** Until it reaches its post nothing can hurt it. */
  entered: boolean;
  /** Seconds spent at its post. */
  age: number;
  /** Seconds until the shot it is aiming goes off, or 0. */
  telegraph: number;
  attackIn: number;
  flash: number;
}

export interface State {
  tick: number;
  rng: Rng;
  field: Field;
  phase: 'fight' | 'upgrade' | 'over';
  score: number;
  wave: number;
  hull: number;
  /** Shield charge. */
  shield: number;
  /** Seconds the raised shield still lasts, or 0. */
  shieldFor: number;
  invulnerable: number;
  combo: number;
  bestCombo: number;
  /** Took damage during this wave. */
  hurt: boolean;
  levels: Levels;
  autoFire: boolean;
  fireIn: number;
  spawnLeft: number;
  spawnIn: number;
  /** Seconds until the upgrades are offered, once a wave is cleared. */
  offerIn: number;
  nextId: number;
  ship: { x: number; y: number; w: number; h: number };
  bolts: Shot[];
  enemies: Enemy[];
  shots: Shot[];
  boss: Boss | null;
}

export interface Controls {
  /** -1 to 1, right and up. Ignored while `aim` is set. */
  x: number;
  y: number;
  /** Where a finger or a held mouse button wants the ship. */
  aim: { x: number; y: number } | null;
  fire: boolean;
  /** Presses on the play surface since the last step. Each one is a shot of its own. */
  presses: number;
  shield: boolean;
  toggleAuto: boolean;
  pick: UpgradeKey | null;
}

export type HeroEvent =
  | { type: 'fire'; x: number; y: number }
  | { type: 'autoFire'; on: boolean }
  | { type: 'hit'; x: number; y: number }
  | { type: 'kill'; kind: EnemyKind; x: number; y: number; points: number }
  | { type: 'block'; x: number; y: number; points: number }
  | { type: 'hurt'; damage: number }
  | { type: 'crash' }
  | { type: 'shieldUp' }
  | { type: 'shieldDown' }
  | { type: 'wave'; wave: number }
  | { type: 'cleared'; wave: number; flawless: boolean; bonus: number }
  | { type: 'offer' }
  | { type: 'upgrade'; key: UpgradeKey }
  | { type: 'telegraph' }
  | { type: 'bossFire'; x: number; y: number }
  | { type: 'bossDown'; kind: number; x: number; y: number; points: number };

export const isBossWave = (wave: number) => wave % RULES.bossEvery === 0;
const bossKind = (wave: number) => (wave / RULES.bossEvery - 1) % BOSSES.length;

export const waveName = (wave: number): string =>
  (isBossWave(wave) ? BOSSES[bossKind(wave)] : WAVES[(wave - 1) % WAVES.length]) ?? '';

export const fireCooldown = (level: number) => Math.max(0.08, RULES.fireEvery * 0.82 ** level);
export const shieldMax = (level: number) => 100 + level * 40;
export const shieldRegen = (level: number) => 14 + level * 6;
export const shieldSeconds = (level: number) => 2.4 + level * 0.7;

const sized = ({ w, h }: Field, [share, min, max]: [number, number, number]) =>
  clamp(Math.min(w, h) * share, min * PX, max * PX);

export function createState(seed: number, field: Field): State {
  const w = sized(field, [0.085, 24, 56]);
  const state: State = {
    tick: 0,
    rng: createRng(seed),
    field,
    phase: 'fight',
    score: 0,
    wave: 0,
    hull: RULES.hull,
    shield: shieldMax(0),
    shieldFor: 0,
    invulnerable: 0,
    combo: 1,
    bestCombo: 1,
    hurt: false,
    levels: { firerate: 0, spread: 0, shield: 0 },
    autoFire: false,
    fireIn: 0,
    spawnLeft: 0,
    spawnIn: 0,
    offerIn: 0,
    nextId: 1,
    ship: { x: field.w * 0.14, y: field.h * 0.5, w, h: w * 0.66 },
    bolts: [],
    enemies: [],
    shots: [],
    boss: null,
  };
  startWave(state, 1);
  return state;
}

export function step(state: State, input: Controls): HeroEvent[] {
  const events: HeroEvent[] = [];
  state.tick++;
  if (state.phase === 'fight') fight(state, input, events);
  else if (state.phase === 'upgrade') waitForPick(state, input, events);
  return events;
}

function fight(state: State, input: Controls, events: HeroEvent[]): void {
  if (input.toggleAuto) {
    state.autoFire = !state.autoFire;
    events.push({ type: 'autoFire', on: state.autoFire });
  }
  if (input.shield) raiseShield(state, events);
  fireGuns(state, input, events);
  moveShip(state, input);
  updateShield(state, events);
  if (state.boss) moveBoss(state, state.boss, events);
  else spawn(state);
  moveEnemies(state);
  moveShots(state);
  hitTargets(state, events);
  hitShip(state, events);
  state.invulnerable = Math.max(0, state.invulnerable - STEP);
  const cleared = !state.boss && state.spawnLeft === 0 && state.enemies.length === 0;
  if (cleared && state.hull > 0) clearWave(state, events);
}

function startWave(state: State, wave: number): void {
  const { field } = state;
  state.phase = 'fight';
  state.wave = wave;
  state.hurt = false;
  state.enemies = [];
  state.shots = [];
  state.boss = null;
  if (!isBossWave(wave)) {
    state.spawnLeft = Math.min(6 + wave * 2, 26);
    state.spawnIn = 0.45;
    return;
  }
  const hp = 60 + wave * 14;
  state.boss = {
    kind: bossKind(wave),
    x: field.w + 100 * PX,
    y: field.h / 2,
    size: sized(field, [0.18, 60, 170]),
    hp,
    maxHp: hp,
    entered: false,
    age: 0,
    telegraph: 0,
    attackIn: 2.4,
    flash: 0,
  };
}

function clearWave(state: State, events: HeroEvent[]): void {
  const flawless = !state.hurt;
  if (flawless) state.combo = Math.min(state.combo + 1, RULES.maxCombo);
  state.bestCombo = Math.max(state.bestCombo, state.combo);
  const bonus = RULES.waveBonus * state.wave * (flawless ? state.combo : 1);
  state.score += bonus;
  state.bolts = [];
  state.phase = 'upgrade';
  state.offerIn = RULES.offerDelay;
  events.push({ type: 'cleared', wave: state.wave, flawless, bonus });
}

function waitForPick(state: State, input: Controls, events: HeroEvent[]): void {
  if (state.offerIn > 0) {
    state.offerIn = Math.max(0, state.offerIn - STEP);
    if (state.offerIn === 0) events.push({ type: 'offer' });
    return;
  }
  if (!input.pick) return;
  const { levels } = state;
  levels[input.pick] = Math.min(levels[input.pick] + 1, RULES.maxLevel);
  if (input.pick === 'shield') state.shield = shieldMax(levels.shield);
  events.push({ type: 'upgrade', key: input.pick });
  startWave(state, state.wave + 1);
  events.push({ type: 'wave', wave: state.wave });
}

function fireGuns(state: State, input: Controls, events: HeroEvent[]): void {
  if (!state.autoFire) for (let i = 0; i < input.presses; i++) fire(state, events);
  state.fireIn = Math.max(0, state.fireIn - STEP);
  if (state.fireIn > 0 || !(input.fire || state.autoFire)) return;
  fire(state, events);
  state.fireIn = fireCooldown(state.levels.firerate);
}

function fire(state: State, events: HeroEvent[]): void {
  const { ship, field, levels } = state;
  const speed = RULES.boltSpeed * field.w;
  const count = 1 + levels.spread;
  const x = ship.x + ship.w * 0.55;
  for (let i = 0; i < count; i++) {
    const angle = (i - (count - 1) / 2) * RULES.boltFan;
    state.bolts.push({
      x,
      y: ship.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      r: Math.max(3 * PX, ship.w * 0.1),
    });
  }
  events.push({ type: 'fire', x, y: ship.y });
}

function moveShip({ ship, field }: State, { x, y, aim }: Controls): void {
  const keep = (px: number, py: number) => {
    ship.x = clamp(px, ship.w * 0.4, field.w * RULES.shipReach);
    ship.y = clamp(py, ship.h, field.h);
  };
  if (!aim) {
    keep(ship.x + x * RULES.shipSpeedX * field.w * STEP, ship.y + y * RULES.shipSpeedY * field.h * STEP);
    return;
  }
  const near = RULES.shipFollow * STEP;
  const goalX = clamp(aim.x, ship.w * 0.4, field.w * RULES.shipReach);
  const goalY = clamp(aim.y, ship.h, field.h);
  keep(ship.x + (goalX - ship.x) * near, ship.y + (goalY - ship.y) * near);
}

function raiseShield(state: State, events: HeroEvent[]): void {
  if (state.shield < RULES.shieldCost || state.shieldFor > 0) return;
  state.shield -= RULES.shieldCost;
  state.shieldFor = shieldSeconds(state.levels.shield);
  events.push({ type: 'shieldUp' });
}

function updateShield(state: State, events: HeroEvent[]): void {
  const level = state.levels.shield;
  if (state.shieldFor > 0) {
    state.shieldFor = Math.max(0, state.shieldFor - STEP);
    if (state.shieldFor === 0) events.push({ type: 'shieldDown' });
    return;
  }
  state.shield = Math.min(shieldMax(level), state.shield + shieldRegen(level) * STEP);
}

function spawn(state: State): void {
  if (state.spawnLeft === 0) return;
  state.spawnIn -= STEP;
  if (state.spawnIn > 0) return;
  state.spawnIn = Math.max(0.35, 1 - state.wave * 0.05);
  const { rng, field } = state;
  const { kind, pattern } = chooseEnemy(state);
  if (pattern !== 'formation') {
    addEnemy(state, kind, pattern, range(rng, 0.14, 0.88) * field.h);
    state.spawnLeft--;
    return;
  }
  const middle = range(rng, 0.25, 0.75) * field.h;
  const count = Math.min(3, state.spawnLeft);
  for (let i = 0; i < count; i++) addEnemy(state, kind, pattern, middle + (1 - i) * 0.13 * field.h);
  state.spawnLeft -= count;
}

function chooseEnemy({ rng, wave }: State): { kind: EnemyKind; pattern: Pattern } {
  if (wave === 3) return { kind: 'phantom', pattern: 'dive' };
  const roll = random(rng);
  const kind = roll < 0.5 ? 'comet' : roll < 0.8 ? 'drone' : 'phantom';
  const pattern = pick(rng, PATTERNS[kind]);
  return { kind, pattern: wave >= 4 && chance(rng, 0.25) ? 'formation' : pattern };
}

function addEnemy(state: State, kind: EnemyKind, pattern: Pattern, height: number): void {
  const { rng, field, wave } = state;
  const rules = ENEMIES[kind];
  const y = clamp(height, 40 * PX, field.h * 0.94);
  state.enemies.push({
    id: state.nextId++,
    kind,
    pattern,
    x: field.w + 60 * PX,
    y,
    baseY: y,
    age: 0,
    size: sized(field, rules.size),
    hp: rules.hp,
    vx: -(rules.speed + rules.ramp * wave) * field.w,
    freq: range(rng, ...rules.freq),
    sway: rules.sway * field.h,
    flash: 0,
  });
}

function moveEnemies(state: State): void {
  const { ship, field } = state;
  for (const enemy of state.enemies) {
    enemy.age += STEP;
    enemy.x += enemy.vx * STEP;
    if (enemy.pattern === 'dive') enemy.y += (ship.y - enemy.y) * 1.4 * STEP;
    else if (enemy.pattern !== 'straight') {
      enemy.y = enemy.baseY - Math.sin(enemy.age * enemy.freq) * enemy.sway;
    }
    enemy.y = clamp(enemy.y, enemy.size, field.h);
    enemy.flash = Math.max(0, enemy.flash - STEP);
  }
  state.enemies = state.enemies.filter((enemy) => enemy.x >= -80 * PX);
}

function moveShots(state: State): void {
  const { field } = state;
  const edge = 30 * PX;
  const inside = (shot: Shot) => {
    shot.x += shot.vx * STEP;
    shot.y += shot.vy * STEP;
    return shot.x > -edge && shot.x < field.w + edge && shot.y > -edge && shot.y < field.h + edge;
  };
  state.bolts = state.bolts.filter(inside);
  state.shots = state.shots.filter(inside);
}

const touches = (a: { x: number; y: number }, b: { x: number; y: number }, dx: number, dy: number) =>
  Math.abs(a.x - b.x) < dx && Math.abs(a.y - b.y) < dy;

function award(state: State, base: number): number {
  const points = Math.round(base * state.combo);
  state.score += points;
  return points;
}

/** The player's bolts against enemies and the boss. */
function hitTargets(state: State, events: HeroEvent[]): void {
  state.bolts = state.bolts.filter((bolt) => {
    const { x, y } = bolt;
    const reach = (size: number) => size / 2 + bolt.r;
    const enemy = state.enemies.find((e) => e.hp > 0 && touches(bolt, e, reach(e.size), reach(e.size)));
    if (enemy) {
      enemy.hp--;
      enemy.flash = 0.12;
      events.push({ type: 'hit', x, y });
      if (enemy.hp > 0) return false;
      const points = award(state, ENEMIES[enemy.kind].points);
      events.push({ type: 'kill', kind: enemy.kind, x: enemy.x, y: enemy.y, points });
      return false;
    }
    const { boss } = state;
    if (!boss?.entered || !touches(bolt, boss, reach(boss.size), reach(boss.size))) return true;
    boss.hp--;
    boss.flash = 0.1;
    events.push({ type: 'hit', x, y });
    if (boss.hp > 0) return false;
    const points = award(state, RULES.bossPoints);
    events.push({ type: 'bossDown', kind: boss.kind, x: boss.x, y: boss.y, points });
    state.boss = null;
    state.shots = [];
    return false;
  });
  state.enemies = state.enemies.filter((enemy) => enemy.hp > 0);
}

/** Enemies and their shots against the ship. Whatever touches it is used up, even while it cannot be hurt. */
function hitShip(state: State, events: HeroEvent[]): void {
  const { ship } = state;
  const reached = (thing: { x: number; y: number }, half: number) =>
    touches(thing, ship, half + ship.w / 2, half + ship.h / 2);
  state.enemies = state.enemies.filter((enemy) => {
    if (!reached(enemy, enemy.size / 2)) return true;
    const { points, damage } = ENEMIES[enemy.kind];
    if (state.shieldFor > 0) {
      events.push({ type: 'block', x: enemy.x, y: enemy.y, points: award(state, points / 2) });
    } else hurt(state, damage, events);
    return false;
  });
  state.shots = state.shots.filter((shot) => {
    if (!reached(shot, shot.r)) return true;
    if (state.shieldFor > 0) events.push({ type: 'block', x: shot.x, y: shot.y, points: 0 });
    else hurt(state, RULES.bossDamage, events);
    return false;
  });
}

function hurt(state: State, damage: number, events: HeroEvent[]): void {
  if (state.invulnerable > 0 || state.phase !== 'fight') return;
  state.hull = Math.max(0, state.hull - damage);
  state.combo = 1;
  state.hurt = true;
  state.invulnerable = RULES.invulnerable;
  events.push({ type: 'hurt', damage });
  if (state.hull > 0) return;
  state.phase = 'over';
  events.push({ type: 'crash' });
}

function moveBoss(state: State, boss: Boss, events: HeroEvent[]): void {
  const { rng, field } = state;
  boss.flash = Math.max(0, boss.flash - STEP);
  if (!boss.entered) {
    const post = field.w * 0.74;
    boss.x += (post - boss.x) * 2.2 * STEP;
    boss.entered = Math.abs(boss.x - post) < 4 * PX;
    return;
  }
  boss.age += STEP;
  const sway = Math.sin(boss.age * 0.9) * field.h * 0.3;
  boss.y = clamp(field.h / 2 - sway, boss.size / 2, field.h - boss.size / 2);
  if (boss.telegraph > 0) {
    boss.telegraph = Math.max(0, boss.telegraph - STEP);
    if (boss.telegraph > 0) return;
    bossFire(state, boss, events);
    boss.attackIn = range(rng, 1.9, 3);
    return;
  }
  boss.attackIn -= STEP;
  if (boss.attackIn > 0) return;
  boss.telegraph = RULES.telegraph;
  events.push({ type: 'telegraph' });
}

/** Where a boss's shots leave it. */
export const muzzle = (boss: Boss) => ({ x: boss.x - boss.size * 0.4, y: boss.y });

function bossFire({ ship, field, shots }: State, boss: Boss, events: HeroEvent[]): void {
  const aim = Math.atan2(ship.y - boss.y, ship.x - boss.x);
  const speed = RULES.bossShotSpeed * field.w;
  const { x, y } = muzzle(boss);
  for (let i = -2; i <= 2; i++) {
    const angle = aim + i * RULES.bossFan;
    shots.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      r: Math.max(4 * PX, boss.size * 0.06),
    });
  }
  events.push({ type: 'bossFire', x, y });
}
