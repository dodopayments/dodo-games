import { STEP } from '../../engine/loop.ts';
import { clamp, lerp } from '../../engine/math.ts';
import { createRng, pick, type Rng, random } from '../../engine/rng.ts';

export const HOLES = 9;

/** Times are seconds. */
export const RULES = {
  lives: 3,
  rampSeconds: 75,
  intervalStart: 1.05,
  intervalEnd: 0.52,
  lifetimeStart: 1.55,
  lifetimeEnd: 0.82,
  /** Time already on the pop timer when a run starts. */
  headStart: 0.5,
  maxActive: 3,
  maxActiveGain: 2,
  points: { fraud: 10, golden: 20, decoy: 15 },
  penalty: 25,
  safeBonus: 2,
  frenzyEvery: 25,
  frenzySeconds: 5,
  frenzyInterval: 0.55,
  /** How long a hole stays busy after a hit, and after a target left by itself. */
  hitCooldown: 0.24,
  leaveCooldown: 0.2,
} as const;

export type Kind = 'fraud' | 'golden' | 'decoy' | 'legit';

const LIFETIME: Record<Kind, number> = { fraud: 1, golden: 0.62, decoy: 1.15, legit: 1 };

/** `up` can be whacked. The rest are on their way out and only keep the hole busy. */
export type Pose = 'up' | 'hit' | 'left' | 'blown';

export interface Target {
  id: number;
  /** 0 to 8 in reading order, seen from the player. */
  hole: number;
  kind: Kind;
  pose: Pose;
  /** Seconds since it popped up, or since it stopped being `up`. */
  age: number;
  life: number;
}

export interface State {
  tick: number;
  rng: Rng;
  phase: 'play' | 'over';
  seconds: number;
  sincePop: number;
  nextId: number;
  targets: Target[];
  score: number;
  lives: number;
  combo: number;
  bestCombo: number;
  blocked: number;
  sinceFrenzy: number;
  /** Seconds of frenzy left, 0 when there is none. */
  frenzy: number;
}

export type WhackEvent =
  | { type: 'pop'; hole: number; kind: Kind }
  | { type: 'miss'; hole: number }
  | { type: 'hit'; hole: number; kind: Exclude<Kind, 'legit'>; points: number }
  | { type: 'wrong'; hole: number }
  | { type: 'safe'; hole: number }
  | { type: 'escape'; hole: number }
  | { type: 'blast'; hole: number }
  | { type: 'frenzy' }
  | { type: 'calm' }
  | { type: 'over' };

export function createState(seed: number): State {
  return {
    tick: 0,
    rng: createRng(seed),
    phase: 'play',
    seconds: 0,
    sincePop: RULES.headStart,
    nextId: 1,
    targets: [],
    score: 0,
    lives: RULES.lives,
    combo: 0,
    bestCombo: 0,
    blocked: 0,
    sinceFrenzy: 0,
    frenzy: 0,
  };
}

export const multiplier = (combo: number) => (combo >= 10 ? 4 : combo >= 6 ? 3 : combo >= 3 ? 2 : 1);

/** Advances the rules by one step. `whacks` are the holes hit since the last one, in order. */
export function step(state: State, whacks: number[]): WhackEvent[] {
  const events: WhackEvent[] = [];
  state.tick++;
  for (const target of state.targets) target.age += STEP;
  if (state.phase === 'play') {
    state.seconds += STEP;
    for (const hole of whacks) whack(state, hole, events);
    if (state.frenzy > 0) {
      state.frenzy = Math.max(0, state.frenzy - STEP);
      if (state.frenzy === 0) events.push({ type: 'calm' });
    }
    popUp(state, events);
    expire(state, events);
  }
  state.targets = state.targets.filter((target) => target.pose === 'up' || target.age < cooldown(target));
  return events;
}

const cooldown = (target: Target) => (target.pose === 'hit' ? RULES.hitCooldown : RULES.leaveCooldown);

function retire(target: Target, pose: Exclude<Pose, 'up'>): void {
  target.pose = pose;
  target.age = 0;
}

function whack(state: State, hole: number, events: WhackEvent[]): void {
  const target = state.targets.find((t) => t.hole === hole && t.pose === 'up');
  if (!target) {
    events.push({ type: 'miss', hole });
    return;
  }
  retire(target, 'hit');
  if (target.kind === 'legit') {
    state.combo = 0;
    state.score = Math.max(0, state.score - RULES.penalty);
    events.push({ type: 'wrong', hole });
    return;
  }
  state.combo++;
  state.bestCombo = Math.max(state.bestCombo, state.combo);
  state.blocked++;
  state.sinceFrenzy++;
  const points = RULES.points[target.kind] * multiplier(state.combo);
  state.score += points;
  events.push({ type: 'hit', hole, kind: target.kind, points });
  if (state.frenzy > 0 || state.sinceFrenzy < RULES.frenzyEvery) return;
  state.sinceFrenzy = 0;
  state.frenzy = RULES.frenzySeconds;
  events.push({ type: 'frenzy' });
}

function popUp(state: State, events: WhackEvent[]): void {
  state.sincePop += STEP;
  const frenzy = state.frenzy > 0;
  const ramp = clamp(state.seconds / RULES.rampSeconds, 0, 1);
  const interval = lerp(RULES.intervalStart, RULES.intervalEnd, ramp) * (frenzy ? RULES.frenzyInterval : 1);
  if (state.sincePop < interval) return;
  const maxActive = RULES.maxActive + Math.floor(ramp * RULES.maxActiveGain) + (frenzy ? 1 : 0);
  if (state.targets.filter((t) => t.pose === 'up').length >= maxActive) return;
  const free = Array.from({ length: HOLES }, (_, hole) => hole).filter(
    (hole) => !state.targets.some((t) => t.hole === hole),
  );
  if (free.length === 0) return;

  const hole = pick(state.rng, free);
  const kind = pickKind(state);
  const life = lerp(RULES.lifetimeStart, RULES.lifetimeEnd, ramp) * LIFETIME[kind];
  state.targets.push({ id: state.nextId++, hole, kind, pose: 'up', age: 0, life });
  events.push({ type: 'pop', hole, kind });
  state.sincePop = 0;
}

function pickKind(state: State): Kind {
  const roll = random(state.rng);
  if (state.frenzy > 0) return roll < 0.22 ? 'golden' : 'fraud';
  if (roll < 0.2) return 'legit';
  if (roll < 0.29) return 'golden';
  if (roll < 0.44) return 'decoy';
  return 'fraud';
}

function expire(state: State, events: WhackEvent[]): void {
  for (const target of state.targets) {
    if (target.pose !== 'up' || target.age < target.life) continue;
    const { hole } = target;
    switch (target.kind) {
      case 'legit':
        retire(target, 'left');
        state.score += RULES.safeBonus;
        events.push({ type: 'safe', hole });
        break;
      case 'fraud':
      case 'golden':
        retire(target, 'left');
        state.combo = 0;
        events.push({ type: 'escape', hole });
        break;
      case 'decoy':
        retire(target, 'blown');
        state.combo = 0;
        state.lives--;
        events.push({ type: 'blast', hole });
        if (state.lives > 0) break;
        end(state, events);
        return;
    }
  }
}

function end(state: State, events: WhackEvent[]): void {
  state.phase = 'over';
  state.frenzy = 0;
  for (const target of state.targets) if (target.pose === 'up') retire(target, 'left');
  events.push({ type: 'over' });
}
