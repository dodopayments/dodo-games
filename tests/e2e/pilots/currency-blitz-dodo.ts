import { nextKey } from '../../../src/games/currency-blitz-dodo/autoplay.ts';
import type { Key, State } from '../../../src/games/currency-blitz-dodo/sim.ts';
import type { Pilot } from '../player.ts';

const CODES: Partial<Record<Key, string>> = {
  '.': 'Period',
  back: 'Backspace',
  clear: 'Delete',
  submit: 'Enter',
  freeze: 'KeyF',
};
const codeOf = (key: Key) => CODES[key] ?? `Digit${key}`;

export const pilot: Pilot<State> = {
  score: (state) => state.score,
  scored: (state) => state.correct > 0,
  mode: 'easy',
  overFields: ['correct', 'streak', 'difficulty'],

  play: (player, done) =>
    player.loop(done, async (state) => {
      const key = nextKey(state);
      if (key) await player.press(codeOf(key));
    }),

  touch: (player, done) =>
    player.loop(done, async (state) => {
      const key = nextKey(state);
      if (key) await player.tapPad(codeOf(key));
    }),

  finish: (player) =>
    player.loop(
      () => false,
      async (state) => {
        if (state.phase === 'ask') await player.press(state.typed === '1' ? 'Enter' : 'Digit1');
      },
    ),
};
