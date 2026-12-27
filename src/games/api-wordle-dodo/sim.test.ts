import { describe, expect, test } from 'vitest';
import { dayIndex } from '../../engine/day.ts';
import { dailyWord } from './daily.ts';
import {
  type Command,
  createRound,
  isOver,
  judge,
  letterMarks,
  type Round,
  RULES,
  type State,
  shareText,
  step,
  tierOf,
  type WordleEvent,
} from './sim.ts';
import {
  dailyRecord,
  expireStreak,
  parseDaily,
  parseStats,
  recordRound,
  type Stats,
  winRate,
} from './stats.ts';
import { TERMS, WORDS } from './words.ts';

const ROW_TURN = (RULES.letters - 1) * RULES.stagger + 2 * RULES.half;

const round = (target: string, options: Partial<Round> = {}): State => ({
  ...createRound({ mode: 'free', day: 20813, hard: false, seed: 1, ...options }),
  target,
});
const type = (word: string): Command[] => [...word].map((letter) => ({ type: 'letter', letter }));

/** Types a word, submits it and waits until the row lies still. */
function play(state: State, word: string): WordleEvent[] {
  const events = step(state, [...type(word), { type: 'submit' }]);
  while (state.phase === 'turning') events.push(...step(state, []));
  return events;
}
const clear = (state: State) => step(state, Array(RULES.letters).fill({ type: 'erase' }));
const kinds = (events: WordleEvent[]) => events.map((event) => event.type);
const rejection = (events: WordleEvent[]) => {
  const found = events.find((event) => event.type === 'rejected');
  return found?.reason === 'hard' ? found.message : found?.reason;
};

describe('daily word', () => {
  // Printed by the original script, run with its clock set to noon, 23:00 or 00:00 on each date.
  test.each([
    ['2026-02-22T12:00', 20506, 'YIELD'],
    ['2026-02-28T12:00', 20512, 'USAGE'],
    ['2026-03-01T12:00', 20513, 'CROSS'],
    ['2026-12-26T12:00', 20813, 'SHIFT'],
    ['2026-12-31T23:00', 20818, 'TAXES'],
    ['2027-01-01T00:00', 20819, 'STOCK'],
    ['2028-02-29T12:00', 21243, 'BLOCK'],
    ['2030-07-15T12:00', 22110, 'RANGE'],
  ])('%s, local time, is #%i %s', (date, day, word) => {
    expect(dayIndex(new Date(date))).toBe(day);
    expect(dailyWord(day)).toBe(word);
    expect(createRound({ mode: 'daily', day, hard: false, seed: 5 }).target).toBe(word);
  });

  test('the list has 158 different five-letter words, each with a definition', () => {
    expect(new Set(WORDS).size).toBe(158);
    for (const [word, definition] of TERMS) {
      expect(word).toMatch(/^[A-Z]{5}$/);
      expect(definition).not.toBe('');
    }
  });
});

describe('scoring a guess', () => {
  const pattern = (guess: string, target: string) =>
    judge(guess, target)
      .map((mark) => mark[0])
      .join('');

  test.each([
    ['SHIFT', 'SHIFT', 'ccccc'],
    ['MONEY', 'SHIFT', 'aaaaa'],
    ['TRADE', 'SHIFT', 'paaaa'],
    // One T is in place, one is elsewhere.
    ['TOTAL', 'TRUST', 'capaa'],
    // The exact L uses up the only one, so the second L is absent.
    ['TILLS', 'VALUE', 'aacaa'],
    ['ERROR', 'ORDER', 'pcapc'],
  ])('%s against %s is %s', (guess, target, expected) => {
    expect(pattern(guess, target)).toBe(expected);
  });
});

describe('typing', () => {
  test('stops at five letters and erases from the end', () => {
    const state = round('SHIFT');
    expect(kinds(step(state, type('MONEYS')))).toEqual(Array(5).fill('typed'));
    expect(step(state, [{ type: 'erase' }])).toEqual([{ type: 'erased', row: 0, col: 4 }]);
    expect(state.typed).toBe('MONE');
    clear(state);
    expect(step(state, [{ type: 'erase' }])).toEqual([]);
  });

  test('rejects short and unknown words and keeps the row as it is', () => {
    const state = round('SHIFT');
    expect(rejection(play(state, 'MON'))).toBe('short');
    expect(rejection(play(state, 'QZ'))).toBe('unknown');
    expect(state).toMatchObject({ typed: 'MONQZ', guesses: [], phase: 'typing' });
  });

  test('ignores every key while a row turns', () => {
    const state = round('SHIFT');
    step(state, [...type('MONEY'), { type: 'submit' }]);
    expect(step(state, [...type('A'), { type: 'erase' }, { type: 'submit' }])).toEqual([]);
    expect(state).toMatchObject({ typed: '', guesses: ['MONEY'] });
  });
});

describe('a turning row', () => {
  test('shows its blocks 6 steps apart, starting after 12, and takes 48 steps', () => {
    const state = round('SHIFT');
    step(state, [...type('TRADE'), { type: 'submit' }]);
    const shown: [number, WordleEvent][] = [];
    while (state.phase === 'turning') for (const event of step(state, [])) shown.push([state.turn, event]);
    expect(state.turn).toBe(ROW_TURN);
    expect(ROW_TURN).toBe(48);
    expect(shown.map(([at]) => at)).toEqual([12, 18, 24, 30, 36]);
    expect(shown[0]?.[1]).toEqual({ type: 'tile', row: 0, col: 0, mark: 'present' });
  });

  test('tells the keyboard about a letter only once its block has turned', () => {
    const state = round('SHIFT');
    step(state, [...type('TRADE'), { type: 'submit' }]);
    for (let i = 0; i < RULES.half - 1; i++) step(state, []);
    expect(letterMarks(state).size).toBe(0);
    step(state, []);
    expect([...letterMarks(state)]).toEqual([['T', 'present']]);
  });

  test('the keyboard keeps the best result of a letter', () => {
    const state = round('TRUST');
    play(state, 'TOTAL');
    expect(letterMarks(state).get('T')).toBe('correct');
    play(state, 'STOCK');
    expect(letterMarks(state).get('T')).toBe('correct');
    expect(letterMarks(state).get('S')).toBe('present');
    expect(letterMarks(state).get('K')).toBe('absent');
  });
});

describe('winning and losing', () => {
  test('the word wins, and the result is known before the row has turned', () => {
    const state = round('SHIFT');
    play(state, 'MONEY');
    const events = step(state, [...type('SHIFT'), { type: 'submit' }]);
    expect(events.slice(-2)).toEqual([
      { type: 'submitted', row: 1 },
      { type: 'finished', won: true },
    ]);
    expect(isOver(state)).toBe(false);
    while (!isOver(state)) events.push(...step(state, []));
    expect(state.phase).toBe('won');
    expect(events.at(-1)).toEqual({ type: 'ended', won: true });
    expect(step(state, type('A'))).toEqual([]);
  });

  test('the sixth wrong guess loses', () => {
    const state = round('SHIFT');
    for (const word of ['MONEY', 'PRICE', 'VAULT', 'BLOCK', 'GRADE']) {
      expect(kinds(play(state, word))).not.toContain('finished');
    }
    const last = play(state, 'QUERY');
    expect(last).toContainEqual({ type: 'finished', won: false });
    expect(state.phase).toBe('lost');
  });

  test('the word still wins on the sixth guess', () => {
    const state = round('SHIFT');
    for (const word of ['MONEY', 'PRICE', 'VAULT', 'BLOCK', 'GRADE', 'SHIFT']) play(state, word);
    expect(state.phase).toBe('won');
  });

  test('wins are graded by guesses', () => {
    expect([1, 2, 3, 4, 5, 6].map(tierOf)).toEqual(['ace', 'ace', 'great', 'great', 'ok', 'ok']);
  });
});

describe('hard mode', () => {
  const toggle: Command = { type: 'hard' };

  test('wants found letters again, however often they were found', () => {
    const state = round('TOTAL', { hard: true });
    play(state, 'STOCK');
    expect(rejection(play(state, 'TRADE'))).toBe('Hard mode: guess must contain O.');
    clear(state);

    const twice = round('TOTAL', { hard: true });
    play(twice, 'TRUST');
    expect(rejection(play(twice, 'TOKEN'))).toBe('Hard mode: guess must contain T.');
  });

  test('wants found places again, and names the place before a missing letter', () => {
    const state = round('TALLY', { hard: true });
    play(state, 'TILLS');
    for (const word of ['TOTAL', 'TRADE']) {
      expect(rejection(play(state, word))).toBe('Hard mode: 3rd letter must be L.');
      clear(state);
    }
    expect(rejection(play(state, 'TALLY'))).toBeUndefined();
    expect(state.phase).toBe('won');
  });

  test('does nothing while it is off', () => {
    const state = round('TOTAL');
    play(state, 'STOCK');
    expect(rejection(play(state, 'TRADE'))).toBeUndefined();
  });

  test('can only change before the first guess', () => {
    const state = round('TOTAL');
    expect(step(state, [toggle])).toEqual([{ type: 'hard', on: true }]);
    expect(step(state, [toggle])).toEqual([{ type: 'hard', on: false }]);
    play(state, 'STOCK');
    expect(step(state, [toggle])).toEqual([{ type: 'hardLocked' }]);
    expect(state.hard).toBe(false);
  });
});

describe('rounds', () => {
  test('free play never deals the same word twice in a row', () => {
    const dealt = WORDS.map((_, seed) => createRound({ mode: 'free', day: 1, hard: false, seed }).target);
    expect(new Set(dealt).size).toBeGreaterThan(60);
    dealt.forEach((last, seed) => {
      expect(createRound({ mode: 'free', day: 1, hard: false, seed, last }).target).not.toBe(last);
    });
  });

  test('a daily played earlier today comes back finished, with its board', () => {
    const done = { won: true, guesses: ['TRADE', 'MONEY', 'SHIFT'] };
    const state = createRound({ mode: 'daily', day: 20813, hard: false, seed: 1, done });
    expect(isOver(state)).toBe(true);
    expect(state.marks).toEqual(done.guesses.map((guess) => judge(guess, 'SHIFT')));
    expect(letterMarks(state).get('S')).toBe('correct');
  });

  test('a daily played on the old site, which kept no guesses, shows its word', () => {
    const done = { won: false, guesses: [] };
    const state = createRound({ mode: 'daily', day: 20813, hard: false, seed: 1, done });
    expect(state).toMatchObject({ phase: 'lost', typed: 'SHIFT', guesses: [] });
  });

  test('same seed and same input give the same state', () => {
    const run = () => {
      const state = createRound({ mode: 'free', day: 20813, hard: true, seed: 42 });
      for (const word of ['MONEY', 'QQQQQ', 'PRICE']) play(state, word);
      return state;
    };
    expect(run()).toEqual(run());
  });
});

describe('shared text', () => {
  // Both copied by the original script.
  test('a daily carries its number', () => {
    const state = createRound({ mode: 'daily', day: 20813, hard: false, seed: 1 });
    for (const word of ['TRADE', 'MONEY', 'SHIFT']) play(state, word);
    expect(shareText(state)).toBe('API Wordle Dodo #20813 3/6\n\n🟨⬛⬛⬛⬛\n⬛⬛⬛⬛⬛\n🟩🟩🟩🟩🟩');
  });

  test('a lost free round shows an X and no number', () => {
    const state = round('STACK');
    for (const word of ['TRADE', 'MONEY', 'PRICE', 'VAULT', 'BLOCK', 'INPUT']) play(state, word);
    expect(shareText(state)).toBe(
      'API Wordle Dodo X/6\n\n🟨⬛🟩⬛⬛\n⬛⬛⬛⬛⬛\n⬛⬛⬛🟩⬛\n⬛🟨⬛⬛🟨\n⬛⬛⬛🟩🟩\n⬛⬛⬛⬛🟨',
    );
  });
});

describe('statistics', () => {
  const EMPTY =
    '{"games":0,"wins":0,"currentStreak":0,"maxStreak":0,"guessDist":[0,0,0,0,0,0],"lastDailyDay":null,"lastDailyWon":false}';
  // Written by the original after a daily won in three on day 20813, and then after a free round was lost.
  const AFTER_DAILY =
    '{"games":1,"wins":1,"currentStreak":1,"maxStreak":1,"guessDist":[0,0,1,0,0,0],"lastDailyDay":20813,"lastDailyWon":true}';
  const AFTER_FREE_LOSS =
    '{"games":2,"wins":1,"currentStreak":0,"maxStreak":1,"guessDist":[0,0,1,0,0,0],"lastDailyDay":20813,"lastDailyWon":true}';

  test('are saved byte for byte as the original saves them', () => {
    const empty = parseStats(null);
    expect(JSON.stringify(empty)).toBe(EMPTY);
    const daily = recordRound(empty, { mode: 'daily', day: 20813, won: true, guesses: 3 });
    expect(JSON.stringify(daily)).toBe(AFTER_DAILY);
    const free = recordRound(daily, { mode: 'free', day: 20813, won: false, guesses: 6 });
    expect(JSON.stringify(free)).toBe(AFTER_FREE_LOSS);
  });

  test('saved by the original read back unchanged', () => {
    for (const saved of [AFTER_DAILY, AFTER_FREE_LOSS]) {
      expect(JSON.stringify(parseStats(saved))).toBe(saved);
    }
  });

  // What the original makes of the same values.
  test.each([
    ['{"games":12,"wins":7}', { games: 12, wins: 7, maxStreak: 0, lastDailyDay: null }],
    ['5', { games: 0, maxStreak: 5 }],
    ['{"games":"3","wins":null,"guessDist":[1,2]}', { games: 3, wins: 0, guessDist: [0, 0, 0, 0, 0, 0] }],
    ['nope', { games: 0, maxStreak: 0 }],
    ['[]', { games: 0, maxStreak: 0 }],
  ])('older or broken save %s', (raw, expected) => {
    expect(parseStats(raw)).toMatchObject(expected);
  });

  const running: Stats = { ...parseStats(AFTER_DAILY), games: 9, wins: 6, currentStreak: 4, maxStreak: 6 };

  test('the streak survives the next day and ends after a missed one', () => {
    expect(expireStreak(running, 20813).currentStreak).toBe(4);
    expect(expireStreak(running, 20814).currentStreak).toBe(4);
    expect(expireStreak(running, 20815)).toEqual({ ...running, currentStreak: 0 });
    expect(expireStreak(parseStats('{"currentStreak":3}'), 20815).currentStreak).toBe(3);
  });

  test('free play counts for the streak but not as the daily', () => {
    const free = recordRound(running, { mode: 'free', day: 20820, won: true, guesses: 6 });
    expect(free).toMatchObject({ currentStreak: 5, maxStreak: 6, lastDailyDay: 20813 });
    expect(free.guessDist).toEqual([0, 0, 1, 0, 0, 1]);
  });

  test('win rate is rounded, and zero without games', () => {
    expect(winRate(running)).toBe(67);
    expect(winRate(parseStats(null))).toBe(0);
  });
});

describe('the saved daily board', () => {
  const guesses = ['TRADE', 'MONEY', 'SHIFT'];

  test('comes back on the same day only', () => {
    const raw = dailyRecord(20813, guesses);
    expect(parseDaily(raw, 20813)).toEqual(guesses);
    expect(parseDaily(raw, 20814)).toEqual([]);
  });

  test.each([
    null,
    'nope',
    '{"day":20813}',
    '{"day":20813,"guesses":["TRADE","<img>"]}',
    dailyRecord(20813, Array(7).fill('TRADE')),
  ])('ignores %s', (raw) => {
    expect(parseDaily(raw, 20813)).toEqual([]);
  });
});
