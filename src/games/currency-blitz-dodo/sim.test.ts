import { describe, expect, it } from 'vitest';
import { STEP } from '../../engine/loop.ts';
import { nextKey } from './autoplay.ts';
import {
  type BlitzEvent,
  convert,
  createState,
  formatAmount,
  formatTyped,
  isClose,
  type Key,
  MODES,
  type Mode,
  quote,
  RULES,
  type State,
  secondsLeft,
  step,
} from './sim.ts';

const modes = Object.keys(MODES) as Mode[];
const type = (state: State, text: string) => step(state, [...text] as Key[]);

/** Lets time pass without touching anything. */
function wait(state: State, seconds: number): BlitzEvent[] {
  const events: BlitzEvent[] = [];
  for (let t = 0; t < Math.round(seconds / STEP); t++) events.push(...step(state, []));
  return events;
}

/** Types the right answer in one go and submits it. */
function solve(state: State): BlitzEvent[] {
  type(state, state.question.answer.toFixed(state.question.decimals));
  return step(state, ['submit']);
}

function nextQuestion(state: State): void {
  const { number } = state;
  for (let i = 0; i < 600 && state.number === number && state.phase !== 'closed'; i++) step(state, []);
}

function solveMany(state: State, count: number): void {
  for (let i = 0; i < count; i++) {
    solve(state);
    nextQuestion(state);
  }
}

describe('questions', () => {
  it.each(modes)('%s: can be answered from the quoted rate, never by a tiny guess', (mode) => {
    const state = createState(11, mode);
    for (let i = 0; i < 400; i++) {
      const { from, to, amount, answer, decimals } = state.question;
      const { one, rate } = quote(from, to);
      const byHand = one === from ? amount * rate : amount / rate;
      expect(isClose(byHand, state.question, mode), `${amount} ${from} to ${to}`).toBe(true);
      expect(answer).toBeGreaterThanOrEqual(5);
      expect(isClose(1, state.question, mode)).toBe(false);
      expect(formatAmount(amount, Number.isInteger(amount) ? 0 : 2).length).toBeLessThanOrEqual(10);
      expect(formatAmount(answer, decimals).length).toBeLessThanOrEqual(10);
      solve(state);
      expect(state.verdict).toBe('right');
      nextQuestion(state);
      expect([state.question.from, state.question.to]).not.toEqual([from, to]);
    }
  });

  it('quotes a pair the same way in both directions', () => {
    expect(quote('USD', 'INR')).toEqual({ one: 'USD', many: 'INR', rate: 83.5 });
    expect(quote('INR', 'USD')).toEqual({ one: 'USD', many: 'INR', rate: 83.5 });
  });

  it('gives everybody the same questions for the same seed', () => {
    const [a, b] = [createState(20_000, 'daily'), createState(20_000, 'daily')];
    for (let i = 0; i < 20; i++) {
      expect(a.question).toEqual(b.question);
      solveMany(a, 1);
      solveMany(b, 1);
    }
  });

  it('accepts answers up to the tolerance and no further', () => {
    const question = {
      from: 'USD',
      to: 'INR',
      amount: 100,
      answer: convert(100, 'USD', 'INR'),
      decimals: 0,
    } as const;
    expect(isClose(8350 * 1.02, question, 'easy')).toBe(true);
    expect(isClose(8350 * 0.98, question, 'easy')).toBe(true);
    expect(isClose(8350 * 1.021, question, 'easy')).toBe(false);
    expect(isClose(8350 * 1.02, question, 'hard')).toBe(false);
  });
});

describe('typing', () => {
  it('edits the number and stops at what the board can show', () => {
    const state = createState(1, 'easy');
    type(state, '01234567');
    expect(state.typed).toBe('123456');
    step(state, ['back']);
    expect(state.typed).toBe('12345');
    step(state, ['clear']);
    expect(state.typed).toBe('');
  });

  it('takes a point only where cents count', () => {
    const easy = createState(1, 'easy');
    type(easy, '12.5');
    expect(easy.typed).toBe('125');
    const hard = createState(1, 'hard');
    while (hard.question.decimals === 0) solveMany(hard, 1);
    type(hard, '.5.678');
    expect(hard.typed).toBe('0.56');
  });

  it('does not count an empty answer as a mistake', () => {
    const state = createState(1, 'easy');
    expect(step(state, ['submit'])).toEqual([{ type: 'empty' }]);
    expect(state).toMatchObject({ phase: 'ask', lives: RULES.lives });
  });

  it('shows commas while the number is unfinished', () => {
    expect(formatTyped('')).toBe('');
    expect(formatTyped('12345')).toBe('12,345');
    expect(formatTyped('1234.')).toBe('1,234.');
    expect(formatTyped('0.50')).toBe('0.50');
  });
});

describe('scoring', () => {
  it('pays for speed, and double for a quick answer', () => {
    const slow = createState(3, 'easy');
    wait(slow, 10);
    solve(slow);
    expect(slow.score).toBe(RULES.points + 5 * RULES.speedPoints);

    const quick = createState(3, 'easy');
    wait(quick, 3);
    solve(quick);
    expect(quick.score).toBe((RULES.points + 12 * RULES.speedPoints) * 2);
  });

  it('doubles the multiplier and earns a freeze every five in a row, up to a limit', () => {
    const state = createState(5, 'easy');
    solveMany(state, 5);
    expect(state).toMatchObject({ multiplier: 2, freezes: 2, streak: 5 });
    solveMany(state, 20);
    expect(state).toMatchObject({ multiplier: RULES.maxMultiplier, freezes: RULES.maxFreezes, streak: 25 });
  });

  it('keeps the average and the fastest time of right answers', () => {
    const state = createState(5, 'easy');
    wait(state, 4);
    solve(state);
    nextQuestion(state);
    wait(state, 2);
    solve(state);
    expect(state.spent / state.correct).toBeCloseTo(3, 0);
    expect(state.fastest).toBeCloseTo(2, 1);
  });
});

describe('clock and lives', () => {
  it('loses a life, the streak and the multiplier on a wrong answer', () => {
    const state = createState(5, 'easy');
    solveMany(state, 5);
    type(state, '1');
    expect(step(state, ['submit'])).toEqual([{ type: 'miss', late: false }]);
    expect(state).toMatchObject({ lives: 2, streak: 0, bestStreak: 5, multiplier: 1, verdict: 'wrong' });
  });

  it('warns in the last seconds and then counts as a miss', () => {
    const state = createState(5, 'easy');
    const events = wait(state, MODES.easy.seconds + 0.1);
    expect(events).toEqual([
      { type: 'hurry', left: 3 },
      { type: 'hurry', left: 2 },
      { type: 'hurry', left: 1 },
      { type: 'miss', late: true },
    ]);
    expect(state).toMatchObject({ lives: 2, verdict: 'late' });
  });

  it('adds time for a freeze, once per charge', () => {
    const state = createState(5, 'easy');
    wait(state, 5);
    expect(step(state, ['freeze'])).toEqual([{ type: 'freeze' }]);
    expect(secondsLeft(state)).toBeCloseTo(15, 1);
    expect(step(state, ['freeze'])).toEqual([]);
    expect(state.freezes).toBe(0);
  });

  it('closes after the third miss, once the answer has been shown', () => {
    const state = createState(5, 'easy');
    for (let i = 0; i < RULES.lives; i++) {
      type(state, '1');
      step(state, ['submit']);
      if (i < RULES.lives - 1) nextQuestion(state);
    }
    expect(state).toMatchObject({ lives: 0, phase: 'reveal' });
    expect(wait(state, RULES.showWrong + 0.1)).toEqual([{ type: 'closed' }]);
    expect(state.phase).toBe('closed');
  });
});

it.each(modes)('%s: plays itself', (mode) => {
  const state = createState(9, mode);
  for (let tick = 0; tick < 60 * 60; tick++) {
    const key = tick % 6 === 0 ? nextKey(state) : null;
    step(state, key ? [key] : []);
  }
  expect(state).toMatchObject({ phase: expect.not.stringMatching('closed'), lives: RULES.lives });
  expect(state.correct).toBeGreaterThan(20);
});
