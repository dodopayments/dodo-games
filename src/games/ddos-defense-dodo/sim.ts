import type { Field } from '../../engine/field.ts';
import { STEP } from '../../engine/loop.ts';
import { clamp, TAU } from '../../engine/math.ts';
import { chance, createRng, type Rng, random, range, shuffle } from '../../engine/rng.ts';

/** Distances are the original's CSS pixels on a field 800 px deep. The core stands at 0,0; y runs towards the player. */
export const FIELD_H = 800;
/** Pixels per world unit in the view. */
export const UNIT = 40;

export const RULES = {
  health: 100,
  credits: 300,
  coreRadius: 46,
  speed: 34,
  streakSeconds: 2.6,
  maxMultiplier: 8,
  introSeconds: 1.7,
  /** How far outside the field bots appear. */
  margin: 30,
  shotSpeed: 460,
  healCost: 300,
  healAmount: 30,
} as const;

export const BOTS = {
  basic: { r: 17, hp: 1, speed: 1, credit: 10, damage: 8 },
  fast: { r: 13, hp: 1, speed: 2, credit: 15, damage: 6 },
  tank: { r: 27, hp: 3, speed: 0.55, credit: 34, damage: 16 },
  swarm: { r: 10, hp: 1, speed: 1.35, credit: 6, damage: 4 },
  boss: { r: 56, hp: 20, speed: 0.32, credit: 220, damage: 26 },
} as const;

export type BotKind = keyof typeof BOTS;

export const WAVE_NAMES = [
  'Script Kiddies',
  'Volumetric Flood',
  'Slowloris Swarm',
  'Amplified Reflection',
  'Botnet Uprising',
  'Layer-7 Assault',
  'Credential Stuffers',
  'Zero-Day Rush',
  'Carpet Bombing',
  'Total Blackout',
] as const;

export const UPGRADES = {
  firewall: { name: 'Firewall Turret', max: 5, cost: 500, growth: 1.55 },
  limiter: { name: 'Rate Limiter', max: 5, cost: 600, growth: 1.5 },
  honeypot: { name: 'Honeypot Decoy', max: 3, cost: 700, growth: 1.7 },
  shield: { name: 'CDN Shield', max: 4, cost: 650, growth: 1.5 },
} as const;

export type Upgrade = keyof typeof UPGRADES;
export type Purchase = Upgrade | 'heal';

export interface Bot {
  id: number;
  kind: BotKind;
  x: number;
  y: number;
  hp: number;
  /** Phase of the swarm's weaving. */
  weave: number;
}

export interface Shot {
  id: number;
  x: number;
  y: number;
  target: number;
}

export interface State {
  tick: number;
  field: Field;
  rng: Rng;
  nextId: number;
  /** Nothing moves in the shop. */
  phase: 'wave' | 'shop' | 'down';
  /** Bots blocked. */
  score: number;
  credits: number;
  health: number;
  wave: number;
  bots: Bot[];
  shots: Shot[];
  /** Bots still to come this wave. */
  queue: BotKind[];
  introLeft: number;
  spawnIn: number;
  streak: number;
  streakLeft: number;
  multiplier: number;
  levels: Record<Upgrade, number>;
  /** Hits the CDN shield can still take. */
  shield: number;
  reloadIn: number;
}

export type Command = { type: 'pop'; id: number } | { type: 'buy'; what: Purchase } | { type: 'next' };

export type Popper = 'player' | 'firewall' | 'honeypot';

export type DefenseEvent =
  | { type: 'wave'; wave: number; boss: boolean }
  | { type: 'hurt'; bot: Bot; by: Popper }
  | { type: 'pop'; bot: Bot; by: Popper; gain: number; multiplier: number }
  | { type: 'split'; bot: Bot; children: number[] }
  | { type: 'combo'; multiplier: number }
  | { type: 'fire'; target: Bot }
  | { type: 'absorb'; bot: Bot }
  | { type: 'breach'; bot: Bot; damage: number }
  | { type: 'clear'; wave: number; bonus: number }
  | { type: 'bought'; what: Purchase; name: string }
  | { type: 'down' };

export const isBossWave = (wave: number) => wave % 5 === 0;
export const waveName = (wave: number) => WAVE_NAMES[Math.min(wave, WAVE_NAMES.length) - 1] ?? '';
export const spawnEvery = (wave: number) => Math.max(0.35, 1.15 - wave * 0.05);
export const speedFactor = (level: number) => Math.max(0.28, 1 - level * 0.13);
export const turretRange = (level: number) => 150 + level * 40;
export const turretReload = (level: number) => Math.max(0.28, 1.1 - level * 0.16);
export const shieldMax = (level: number) => level * 3;
/** Distance from the middle of the core at which a bot hits it. */
export const contactAt = (kind: BotKind) => RULES.coreRadius + BOTS[kind].r * 0.4;

/** 0 is healthy, 3 is about to fail. */
export function damageStage(health: number): 0 | 1 | 2 | 3 {
  const left = health / RULES.health;
  return left > 0.75 ? 0 : left > 0.5 ? 1 : left > 0.25 ? 2 : 3;
}

/** Price of the next level, rounded down after every purchase as the original did. */
export function priceOf(what: Purchase, levels: State['levels']): number {
  if (what === 'heal') return RULES.healCost;
  const { cost, growth } = UPGRADES[what];
  let price: number = cost;
  for (let i = 0; i < levels[what]; i++) price = Math.floor(price * growth);
  return price;
}

export function canBuy(state: State, what: Purchase): boolean {
  const useful = what === 'heal' ? state.health < RULES.health : state.levels[what] < UPGRADES[what].max;
  return useful && state.credits >= priceOf(what, state.levels);
}

export function honeypotOf({ levels, field }: Pick<State, 'levels' | 'field'>) {
  const level = levels.honeypot;
  if (level === 0) return null;
  return {
    x: clamp(field.w * 0.22, 60, field.w / 2 - 40),
    y: clamp(field.h * 0.16, 40, field.h / 2 - 40),
    r: 22 + level * 4,
    reach: 90 + level * 55,
  };
}

function waveQueue(wave: number, rng: Rng): BotKind[] {
  const escort = (): BotKind => (chance(rng, 0.5) ? 'swarm' : 'fast');
  if (isBossWave(wave)) {
    return ['boss', ...Array.from({ length: 3 + Math.floor(wave / 5) * 2 }, escort)];
  }
  const many = (kind: BotKind, count: number) => Array.from({ length: count }, () => kind);
  return shuffle(rng, [
    ...many('basic', 4 + wave),
    ...many('fast', Math.floor(wave / 2)),
    ...many('tank', Math.floor(wave / 3)),
    ...many('swarm', wave >= 2 ? 3 + wave : 0),
  ]);
}

function beginWave(state: State): void {
  state.phase = 'wave';
  state.queue = waveQueue(state.wave, state.rng);
  state.spawnIn = spawnEvery(state.wave);
  state.introLeft = RULES.introSeconds;
  state.shield = Math.min(shieldMax(state.levels.shield), state.shield + 1);
}

export function createState(seed: number, field: Field): State {
  const state: State = {
    tick: 0,
    field,
    rng: createRng(seed),
    nextId: 1,
    phase: 'wave',
    score: 0,
    credits: RULES.credits,
    health: RULES.health,
    wave: 1,
    bots: [],
    shots: [],
    queue: [],
    introLeft: 0,
    spawnIn: 0,
    streak: 0,
    streakLeft: 0,
    multiplier: 1,
    levels: { firewall: 0, limiter: 0, honeypot: 0, shield: 0 },
    shield: 0,
    reloadIn: 0,
  };
  beginWave(state);
  return state;
}

function rimPoint({ field, rng }: State): { x: number; y: number } {
  const across = field.w / 2 + RULES.margin;
  const down = field.h / 2 + RULES.margin;
  if (chance(rng, 0.5)) {
    return { x: chance(rng, 0.5) ? -across : across, y: range(rng, -field.h / 2, field.h / 2) };
  }
  return { x: range(rng, -field.w / 2, field.w / 2), y: chance(rng, 0.5) ? -down : down };
}

function spawn(state: State, kind: BotKind, at = rimPoint(state)): number {
  const id = state.nextId++;
  state.bots.push({ id, kind, x: at.x, y: at.y, hp: BOTS[kind].hp, weave: random(state.rng) * TAU });
  return id;
}

function destroy(state: State, bot: Bot, by: Popper, events: DefenseEvent[]): void {
  const { rng } = state;
  state.bots.splice(state.bots.indexOf(bot), 1);
  state.score += 1;
  const multiplier = by === 'player' ? state.multiplier : 1;
  const gain = BOTS[bot.kind].credit * multiplier;
  state.credits += gain;
  events.push({ type: 'pop', bot: { ...bot }, by, gain, multiplier });

  if (by === 'player') {
    state.streak += 1;
    state.streakLeft = RULES.streakSeconds;
    const next = Math.min(1 + Math.floor(state.streak / 5), RULES.maxMultiplier);
    if (next > state.multiplier) events.push({ type: 'combo', multiplier: next });
    state.multiplier = next;
  }

  if (bot.kind !== 'boss') return;
  const children = Array.from({ length: 5 + Math.floor(state.wave / 5) }, () =>
    spawn(state, chance(rng, 0.5) ? 'swarm' : 'fast', {
      x: bot.x + range(rng, -30, 30),
      y: bot.y + range(rng, -30, 30),
    }),
  );
  events.push({ type: 'split', bot: { ...bot }, children });
}

function damage(state: State, bot: Bot, by: Popper, events: DefenseEvent[]): void {
  bot.hp -= 1;
  if (bot.hp > 0) events.push({ type: 'hurt', bot: { ...bot }, by });
  else destroy(state, bot, by, events);
}

function resetStreak(state: State): void {
  state.streak = 0;
  state.streakLeft = 0;
  state.multiplier = 1;
}

function coolStreak(state: State): void {
  if (state.streak === 0) return;
  state.streakLeft -= STEP;
  if (state.streakLeft <= 0) resetStreak(state);
}

function fireTurret(state: State, events: DefenseEvent[]): void {
  const level = state.levels.firewall;
  if (level === 0 || state.bots.length === 0) return;
  state.reloadIn -= STEP;
  if (state.reloadIn > 0) return;
  state.reloadIn = turretReload(level);
  let target: Bot | null = null;
  let nearest = turretRange(level);
  for (const bot of state.bots) {
    const distance = Math.hypot(bot.x, bot.y);
    if (distance >= nearest) continue;
    nearest = distance;
    target = bot;
  }
  if (!target) return;
  state.shots.push({ id: state.nextId++, x: 0, y: 0, target: target.id });
  events.push({ type: 'fire', target: { ...target } });
}

function moveShots(state: State, events: DefenseEvent[]): void {
  state.shots = state.shots.filter((shot) => {
    const target = state.bots.find((bot) => bot.id === shot.target);
    if (!target) return false;
    const angle = Math.atan2(target.y - shot.y, target.x - shot.x);
    shot.x += Math.cos(angle) * RULES.shotSpeed * STEP;
    shot.y += Math.sin(angle) * RULES.shotSpeed * STEP;
    if (Math.hypot(target.x - shot.x, target.y - shot.y) >= BOTS[target.kind].r + 6) return true;
    damage(state, target, 'firewall', events);
    return false;
  });
}

function breach(state: State, bot: Bot, events: DefenseEvent[]): void {
  resetStreak(state);
  state.bots.splice(state.bots.indexOf(bot), 1);
  if (state.shield > 0) {
    state.shield -= 1;
    events.push({ type: 'absorb', bot: { ...bot } });
    return;
  }
  const hit = BOTS[bot.kind].damage;
  state.health = Math.max(0, state.health - hit);
  events.push({ type: 'breach', bot: { ...bot }, damage: hit });
  if (state.health > 0) return;
  state.phase = 'down';
  events.push({ type: 'down' });
}

function moveBots(state: State, events: DefenseEvent[]): void {
  const pot = honeypotOf(state);
  const pace = RULES.speed * speedFactor(state.levels.limiter) * STEP;
  // Newest first, over a copy, so bots that split off a boss this step only start walking in the next.
  for (const bot of [...state.bots].reverse()) {
    const lured = pot !== null && Math.hypot(pot.x - bot.x, pot.y - bot.y) < pot.reach;
    const goal = lured ? pot : { x: 0, y: 0 };
    const { r, speed } = BOTS[bot.kind];
    const angle = Math.atan2(goal.y - bot.y, goal.x - bot.x);
    bot.x += Math.cos(angle) * pace * speed;
    bot.y += Math.sin(angle) * pace * speed;
    if (bot.kind === 'swarm') {
      bot.weave += STEP * 6;
      const sway = Math.sin(bot.weave) * 22 * STEP;
      bot.x -= Math.sin(angle) * sway;
      bot.y += Math.cos(angle) * sway;
    }
    if (lured && Math.hypot(pot.x - bot.x, pot.y - bot.y) < pot.r + r) {
      destroy(state, bot, 'honeypot', events);
      continue;
    }
    if (Math.hypot(bot.x, bot.y) >= contactAt(bot.kind)) continue;
    breach(state, bot, events);
    if (state.phase === 'down') return;
  }
}

function finishWave(state: State, events: DefenseEvent[]): void {
  const bonus = 60 + state.wave * 40;
  state.credits += bonus;
  state.shots = [];
  state.phase = 'shop';
  events.push({ type: 'clear', wave: state.wave, bonus });
}

function buy(state: State, what: Purchase, events: DefenseEvent[]): void {
  if (!canBuy(state, what)) return;
  state.credits -= priceOf(what, state.levels);
  if (what === 'heal') {
    state.health = Math.min(RULES.health, state.health + RULES.healAmount);
    events.push({ type: 'bought', what, name: 'Reboot Core' });
    return;
  }
  state.levels[what] += 1;
  if (what === 'shield') state.shield = shieldMax(state.levels.shield);
  events.push({ type: 'bought', what, name: UPGRADES[what].name });
}

const announceWave = (state: State): DefenseEvent => ({
  type: 'wave',
  wave: state.wave,
  boss: isBossWave(state.wave),
});

function obey(state: State, command: Command, events: DefenseEvent[]): void {
  if (command.type === 'pop') {
    const bot = state.bots.find(({ id }) => id === command.id);
    if (bot) damage(state, bot, 'player', events);
  } else if (state.phase === 'shop' && command.type === 'buy') {
    buy(state, command.what, events);
  } else if (state.phase === 'shop' && command.type === 'next') {
    state.wave += 1;
    beginWave(state);
    events.push(announceWave(state));
  }
}

export function step(state: State, commands: Command[]): DefenseEvent[] {
  const events: DefenseEvent[] = [];
  state.tick += 1;
  if (state.tick === 1) events.push(announceWave(state));
  if (state.phase === 'down') return events;
  for (const command of commands) obey(state, command, events);
  if (state.phase !== 'wave') return events;

  coolStreak(state);
  fireTurret(state, events);
  moveShots(state, events);
  if (state.introLeft > 0) {
    state.introLeft -= STEP;
  } else {
    const kind = state.queue[0];
    if (kind) {
      state.spawnIn -= STEP;
      if (state.spawnIn <= 0) {
        state.queue.shift();
        spawn(state, kind);
        state.spawnIn = spawnEvery(state.wave);
      }
    }
    if (state.queue.length === 0 && state.bots.length === 0) finishWave(state, events);
  }
  if (state.phase === 'wave') moveBots(state, events);
  return events;
}
