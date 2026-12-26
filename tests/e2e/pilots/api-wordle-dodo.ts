import { judge, type State } from '../../../src/games/api-wordle-dodo/sim.ts';
import { WORDS } from '../../../src/games/api-wordle-dodo/words.ts';
import type { Done, Pilot, Player } from '../player.ts';

/** The first word in the list that fits every result on the board. Never looks at the answer. */
export function nextGuess({ guesses, marks }: State): string {
  if (guesses.length === 0) return 'CHECK';
  const fitting = WORDS.find((word) =>
    guesses.every((guess, row) => `${judge(guess, word)}` === `${marks[row]}`),
  );
  if (!fitting) throw new Error('No word fits the board');
  return fitting;
}

interface Pace {
  /** Steps spent looking at the board before a word. */
  think: number;
  /** Steps between two keys. */
  key: number;
}

const HUMAN: Pace = { think: 110, key: 11 };
const FAST: Pace = { think: 2, key: 2 };

/** Types one word per row, with a slip and a correction in the second one, like a person would. */
function solve(player: Player<State>, done: Done<State>, pace: Pace, press: (code: string) => Promise<void>) {
  let next = pace.think;
  let row = -1;
  let word = '';
  let slip = false;
  return player.loop(done, async (state) => {
    if (state.phase !== 'typing' || state.tick < next) return;
    if (row !== state.guesses.length) {
      row = state.guesses.length;
      word = nextGuess(state);
      slip = row === 1 && pace === HUMAN;
      next = state.tick + (row === 0 ? 0 : pace.think);
      return;
    }
    const { typed } = state;
    next = state.tick + pace.key;
    if (!word.startsWith(typed)) {
      next += pace.key * 2;
      await press('Backspace');
    } else if (typed === word) {
      await press('Enter');
    } else if (slip && typed.length === 3) {
      slip = false;
      await press(word[3] === 'E' ? 'KeyR' : 'KeyE');
    } else {
      await press(`Key${word[typed.length]}`);
    }
  });
}

const found = ({ marks, phase }: State) =>
  phase !== 'turning' && marks.some((row) => row.some((mark) => mark !== 'absent'));

export const pilot: Pilot<State> = {
  score: (state) => state.guesses.length,
  scored: found,
  opensPlaying: true,
  untimed: true,
  mode: 'daily',
  overFields: ['won', 'mode', 'streak'],
  best: (state) => (state.phase === 'won' ? 1 : 0),

  play: (player, done) => solve(player, done, HUMAN, (code) => player.press(code)),
  touch: (player, done) => solve(player, done, HUMAN, (code) => player.tapPad(code)),
  finish: (player) =>
    solve(
      player,
      () => false,
      FAST,
      (code) => player.press(code),
    ),
};
