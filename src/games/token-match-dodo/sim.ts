import { STEP } from '../../engine/loop.ts';
import { createRng, shuffle } from '../../engine/rng.ts';

export const SIZES = {
  starter: { label: 'Starter', cols: 4, rows: 3, pairs: 6 },
  growth: { label: 'Growth', cols: 4, rows: 4, pairs: 8 },
  enterprise: { label: 'Enterprise', cols: 6, rows: 4, pairs: 12 },
} as const;
export type Size = keyof typeof SIZES;

export const RULES = {
  match: 100,
  maxMultiplier: 8,
  peekCost: 200,
  /** Seconds. */
  peek: 1,
  mismatch: 0.78,
  winDelay: 0.62,
  bonusPerPair: 45,
  bonusLostPerSecond: 3,
} as const;

export interface Card {
  /** Index into the token list. Two cards share each token. */
  token: number;
  up: boolean;
  matched: boolean;
}

export interface State {
  tick: number;
  size: Size;
  phase: 'play' | 'won';
  cards: Card[];
  /** Cards turned over this move. */
  turned: number[];
  /** Seconds until a wrong pair is covered again, 0 when nothing is being checked. */
  covering: number;
  peeking: number;
  peekUsed: boolean;
  pairs: number;
  moves: number;
  score: number;
  combo: number;
  bestCombo: number;
  seconds: number;
  winIn: number;
}

export type Command = { type: 'flip'; card: number } | { type: 'peek' };

export type MatchEvent =
  | { type: 'flip'; card: number }
  | { type: 'match'; cards: [number, number]; points: number; multiplier: number }
  | { type: 'mismatch'; cards: [number, number] }
  | { type: 'peek' }
  | { type: 'won'; bonus: number };

export function createState(seed: number, size: Size): State {
  const { pairs } = SIZES[size];
  const deck = Array.from({ length: pairs * 2 }, (_, i) => i % pairs);
  return {
    tick: 0,
    size,
    phase: 'play',
    cards: shuffle(createRng(seed), deck).map((token) => ({ token, up: false, matched: false })),
    turned: [],
    covering: 0,
    peeking: 0,
    peekUsed: false,
    pairs: 0,
    moves: 0,
    score: 0,
    combo: 0,
    bestCombo: 0,
    seconds: 0,
    winIn: 0,
  };
}

export function canFlip(state: State, index: number): boolean {
  const card = state.cards[index];
  if (!card || state.phase !== 'play') return false;
  return !card.up && !card.matched && state.covering === 0 && state.peeking === 0;
}

export function step(state: State, commands: Command[]): MatchEvent[] {
  const events: MatchEvent[] = [];
  state.tick++;
  if (state.phase === 'won') return events;
  state.seconds += STEP;

  if (state.winIn > 0) {
    state.winIn = Math.max(0, state.winIn - STEP);
    if (state.winIn === 0) win(state, events);
    return events;
  }
  state.peeking = Math.max(0, state.peeking - STEP);
  if (state.covering > 0) {
    state.covering = Math.max(0, state.covering - STEP);
    if (state.covering === 0) {
      for (const index of state.turned) {
        const card = state.cards[index];
        if (card) card.up = false;
      }
      state.turned = [];
    }
  }
  for (const command of commands) {
    if (command.type === 'peek') peek(state, events);
    else flip(state, command.card, events);
  }
  return events;
}

function flip(state: State, index: number, events: MatchEvent[]): void {
  const card = state.cards[index];
  if (!card || !canFlip(state, index)) return;
  card.up = true;
  state.turned.push(index);
  events.push({ type: 'flip', card: index });
  const [first, second] = state.turned;
  if (first === undefined || second === undefined) return;

  state.moves++;
  const other = state.cards[first];
  if (!other || other.token !== card.token) {
    state.combo = 0;
    state.covering = RULES.mismatch;
    events.push({ type: 'mismatch', cards: [first, second] });
    return;
  }
  card.matched = other.matched = true;
  state.turned = [];
  state.pairs++;
  state.combo++;
  state.bestCombo = Math.max(state.bestCombo, state.combo);
  const multiplier = Math.min(state.combo, RULES.maxMultiplier);
  const points = RULES.match * multiplier;
  state.score += points;
  events.push({ type: 'match', cards: [first, second], points, multiplier });
  if (state.pairs === SIZES[state.size].pairs) state.winIn = RULES.winDelay;
}

function peek(state: State, events: MatchEvent[]): void {
  if (state.peekUsed) return;
  state.peekUsed = true;
  state.peeking = RULES.peek;
  state.score = Math.max(0, state.score - RULES.peekCost);
  events.push({ type: 'peek' });
}

function win(state: State, events: MatchEvent[]): void {
  const { pairs } = SIZES[state.size];
  const bonus = Math.max(
    0,
    pairs * RULES.bonusPerPair - Math.floor(state.seconds) * RULES.bonusLostPerSecond,
  );
  state.score += bonus;
  state.phase = 'won';
  events.push({ type: 'won', bonus });
}

export function formatTime(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`;
}
