import { STEP } from '../../engine/loop.ts';
import { chance, createRng, pick, type Rng, range } from '../../engine/rng.ts';

/** Units of each currency for one US dollar. Fixed, so that a score means the same on any day. */
export const RATES = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  INR: 83.5,
  SGD: 1.34,
  JPY: 149.5,
  AED: 3.67,
  AUD: 1.53,
  CAD: 1.36,
  CHF: 0.88,
} as const;
export type Currency = keyof typeof RATES;
type Pair = readonly [from: Currency, to: Currency];

interface Level {
  label: string;
  seconds: number;
  /** How far off an answer may be, as a share of the right one. */
  tolerance: number;
  cents: boolean;
  pairs: readonly Pair[];
  amounts: readonly number[];
}

const MEDIUM: Level = {
  label: 'Medium',
  seconds: 12,
  tolerance: 0.015,
  cents: false,
  pairs: [
    ['SGD', 'INR'],
    ['INR', 'SGD'],
    ['JPY', 'USD'],
    ['USD', 'JPY'],
    ['AED', 'INR'],
    ['INR', 'AED'],
    ['EUR', 'INR'],
    ['GBP', 'INR'],
  ],
  amounts: [20, 30, 40, 60, 80, 90, 120, 175, 240, 300, 350, 480, 750],
};

export const MODES = {
  easy: {
    label: 'Easy',
    seconds: 15,
    tolerance: 0.02,
    cents: false,
    pairs: [
      ['USD', 'INR'],
      ['INR', 'USD'],
      ['EUR', 'USD'],
      ['USD', 'EUR'],
      ['GBP', 'USD'],
      ['USD', 'GBP'],
    ],
    amounts: [10, 20, 25, 30, 50, 60, 75, 100, 150, 200, 250, 300, 400, 500, 600],
  },
  medium: MEDIUM,
  hard: {
    label: 'Hard',
    seconds: 10,
    tolerance: 0.005,
    cents: true,
    pairs: [
      ['USD', 'CHF'],
      ['CHF', 'USD'],
      ['AUD', 'CAD'],
      ['CAD', 'AUD'],
      ['EUR', 'JPY'],
      ['JPY', 'EUR'],
      ['GBP', 'SGD'],
      ['SGD', 'GBP'],
      ['AED', 'EUR'],
      ['CHF', 'INR'],
      ['AUD', 'INR'],
      ['CAD', 'JPY'],
    ],
    amounts: [37.5, 64.25, 99.99, 128.4, 256.75, 499.5, 812.3, 1250.55],
  },
  daily: { ...MEDIUM, label: 'Daily' },
} as const satisfies Record<string, Level>;
export type Mode = keyof typeof MODES;

export const RULES = {
  lives: 3,
  points: 100,
  /** For every second left on the clock. */
  speedPoints: 8,
  /** Answers within this many seconds score double. */
  fast: 5,
  /** This many right answers in a row double the multiplier and earn a freeze. */
  comboEvery: 5,
  maxMultiplier: 8,
  freezeSeconds: 5,
  maxFreezes: 3,
  /** Seconds the board shows the result before the next customer. A wrong answer takes longer to read. */
  showRight: 0.75,
  showWrong: 1.8,
  /** The clock is heard from here on. */
  hurry: 3,
  /** Digits in front of the point. With commas and cents that fills the ten places on the board. */
  digits: 6,
  /** Odds of an odd amount instead of a round one, on Hard. */
  oddAmount: 0.55,
} as const;

/** Small money: a customer brings thousands of these, not tens, or the answer would round to nothing. */
const SMALL = new Set<Currency>(['INR', 'JPY']);

export interface Question {
  from: Currency;
  to: Currency;
  amount: number;
  /** The right answer, rounded to what the board can show. */
  answer: number;
  /** Decimal places the answer is given in. */
  decimals: 0 | 2;
}

export interface State {
  tick: number;
  rng: Rng;
  mode: Mode;
  phase: 'ask' | 'reveal' | 'closed';
  question: Question;
  /** Counts questions, starting at 1. */
  number: number;
  typed: string;
  /** Seconds since the question went up, and how many it allows. */
  elapsed: number;
  limit: number;
  /** How the last question went, while its answer is on the board. */
  verdict: 'right' | 'wrong' | 'late' | null;
  /** Seconds the answer stays on the board. */
  showing: number;
  lives: number;
  score: number;
  streak: number;
  bestStreak: number;
  multiplier: number;
  freezes: number;
  correct: number;
  /** Seconds spent on right answers, all together and on the quickest one. */
  spent: number;
  fastest: number;
}

export type Key =
  '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'back' | 'clear' | 'submit' | 'freeze';

export type BlitzEvent =
  | { type: 'ask' }
  | { type: 'type' }
  | { type: 'empty' }
  | { type: 'right'; points: number; fast: boolean }
  | { type: 'combo'; multiplier: number }
  | { type: 'miss'; late: boolean }
  | { type: 'freeze' }
  | { type: 'hurry'; left: number }
  | { type: 'closed' };

const round = (value: number, decimals: number) => Math.round(value * 10 ** decimals) / 10 ** decimals;

export function convert(amount: number, from: Currency, to: Currency): number {
  return (amount * RATES[to]) / RATES[from];
}

/** The rate as people quote it, with the bigger number second: 1 USD = 83.5 INR, in both directions. */
export function quote(from: Currency, to: Currency): { one: Currency; many: Currency; rate: number } {
  const [one, many] = RATES[to] >= RATES[from] ? [from, to] : [to, from];
  return { one, many, rate: Number(convert(1, one, many).toPrecision(4)) };
}

function ask(rng: Rng, mode: Mode, last?: Question): Question {
  const level: Level = MODES[mode];
  const [from, to] = pick(
    rng,
    level.pairs.filter((pair) => pair[0] !== last?.from || pair[1] !== last.to),
  );
  let amount = pick(rng, level.amounts);
  if (level.cents && chance(rng, RULES.oddAmount)) amount = range(rng, 20, 1820);
  amount = SMALL.has(from) ? Math.round(amount * 100) : round(amount, 2);
  const decimals = level.cents && !SMALL.has(to) ? 2 : 0;
  return { from, to, amount, answer: round(convert(amount, from, to), decimals), decimals };
}

/** Close counts: mental arithmetic is the game, not long division. */
export function isClose(guess: number, question: Question, mode: Mode): boolean {
  const least = question.decimals > 0 ? 0.05 : 1;
  const slack = Math.max(question.answer * MODES[mode].tolerance, least);
  return Math.abs(guess - question.answer) <= slack + 1e-9;
}

export const secondsLeft = (state: State) => Math.max(0, state.limit - state.elapsed);

export function createState(seed: number, mode: Mode): State {
  const rng = createRng(seed);
  return {
    tick: 0,
    rng,
    mode,
    phase: 'ask',
    question: ask(rng, mode),
    number: 1,
    typed: '',
    elapsed: 0,
    limit: MODES[mode].seconds,
    verdict: null,
    showing: 0,
    lives: RULES.lives,
    score: 0,
    streak: 0,
    bestStreak: 0,
    multiplier: 1,
    freezes: 1,
    correct: 0,
    spent: 0,
    fastest: 0,
  };
}

export function step(state: State, keys: Key[]): BlitzEvent[] {
  const events: BlitzEvent[] = [];
  state.tick++;
  if (state.phase === 'reveal') {
    state.showing -= STEP;
    if (state.showing <= 0) moveOn(state, events);
    return events;
  }
  for (const key of keys) {
    if (state.phase === 'ask') press(state, key, events);
  }
  if (state.phase !== 'ask') return events;
  const before = Math.ceil(secondsLeft(state));
  state.elapsed += STEP;
  const left = Math.ceil(secondsLeft(state));
  if (state.elapsed >= state.limit) miss(state, true, events);
  else if (left < before && left <= RULES.hurry) events.push({ type: 'hurry', left });
  return events;
}

function moveOn(state: State, events: BlitzEvent[]): void {
  if (state.lives === 0) {
    state.phase = 'closed';
    events.push({ type: 'closed' });
    return;
  }
  state.phase = 'ask';
  state.question = ask(state.rng, state.mode, state.question);
  state.number++;
  state.typed = '';
  state.elapsed = 0;
  state.limit = MODES[state.mode].seconds;
  state.verdict = null;
  events.push({ type: 'ask' });
}

function press(state: State, key: Key, events: BlitzEvent[]): void {
  if (key === 'submit') submit(state, events);
  else if (key === 'freeze') freeze(state, events);
  else {
    const typed = edit(state.typed, key, state.question.decimals);
    if (typed === state.typed) return;
    state.typed = typed;
    events.push({ type: 'type' });
  }
}

function edit(typed: string, key: Exclude<Key, 'submit' | 'freeze'>, decimals: number): string {
  if (key === 'back') return typed.slice(0, -1);
  if (key === 'clear') return '';
  const [whole = '', cents] = typed.split('.');
  if (key === '.') return decimals === 0 || cents !== undefined ? typed : `${whole || '0'}.`;
  if (cents !== undefined) return cents.length < decimals ? typed + key : typed;
  if (whole === '0') return key;
  return whole.length < RULES.digits ? typed + key : typed;
}

function freeze(state: State, events: BlitzEvent[]): void {
  if (state.freezes === 0) return;
  state.freezes--;
  state.limit += RULES.freezeSeconds;
  events.push({ type: 'freeze' });
}

function submit(state: State, events: BlitzEvent[]): void {
  if (state.typed === '') {
    events.push({ type: 'empty' });
    return;
  }
  if (isClose(Number(state.typed), state.question, state.mode)) right(state, events);
  else miss(state, false, events);
}

function reveal(state: State, verdict: NonNullable<State['verdict']>, seconds: number): void {
  state.phase = 'reveal';
  state.verdict = verdict;
  state.showing = seconds;
}

function right(state: State, events: BlitzEvent[]): void {
  const { elapsed } = state;
  state.correct++;
  state.streak++;
  state.bestStreak = Math.max(state.bestStreak, state.streak);
  state.spent += elapsed;
  state.fastest = state.correct === 1 ? elapsed : Math.min(state.fastest, elapsed);
  const combo = state.streak % RULES.comboEvery === 0;
  if (combo) {
    state.multiplier = Math.min(RULES.maxMultiplier, state.multiplier * 2);
    state.freezes = Math.min(RULES.maxFreezes, state.freezes + 1);
  }
  const fast = elapsed <= RULES.fast;
  const early = Math.max(0, MODES[state.mode].seconds - elapsed);
  const base = RULES.points + Math.round(early * RULES.speedPoints);
  const points = base * (fast ? 2 : 1) * state.multiplier;
  state.score += points;
  reveal(state, 'right', RULES.showRight);
  events.push({ type: 'right', points, fast });
  if (combo) events.push({ type: 'combo', multiplier: state.multiplier });
}

function miss(state: State, late: boolean, events: BlitzEvent[]): void {
  state.lives--;
  state.streak = 0;
  state.multiplier = 1;
  reveal(state, late ? 'late' : 'wrong', RULES.showWrong);
  events.push({ type: 'miss', late });
}

export function formatAmount(value: number, decimals: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** What has been typed so far, with commas, and with the point or zeros the player is still in the middle of. */
export function formatTyped(typed: string): string {
  const [whole = '', cents] = typed.split('.');
  if (whole === '') return '';
  return `${Number(whole).toLocaleString('en-US')}${cents === undefined ? '' : `.${cents}`}`;
}
