import { createPlayer } from '../../../src/games/ledger-blocks-dodo/autoplay.ts';
import type { Action, State } from '../../../src/games/ledger-blocks-dodo/sim.ts';
import type { Pilot } from '../player.ts';

const KEYS: Record<Action, string> = {
  left: 'ArrowLeft',
  right: 'ArrowRight',
  down: 'ArrowDown',
  turn: 'ArrowUp',
  drop: 'Space',
  hold: 'KeyC',
};

export const pilot: Pilot<State> = {
  score: (state) => state.score,
  scored: (state) => state.lines > 0,

  play(player, done) {
    const next = createPlayer();
    return player.loop(done, async (state) => {
      const action = next(state);
      if (action) await player.press(KEYS[action]);
    });
  },

  /** Taps to turn and swipes to drop on the well itself, and uses the buttons for the rest. */
  touch(player, done) {
    const next = createPlayer();
    return player.loop(done, async (state) => {
      const action = next(state);
      if (action === 'turn') await player.tap(195, 330);
      else if (action === 'drop' && state.piece.id % 2) {
        const y = 240;
        await player.touchStart(180, y);
        await player.touchMove(180, y + 180);
        await player.touchEnd();
      } else if (action) await player.tapPad(KEYS[action]);
    });
  },

  finish: (player) =>
    player.loop(
      () => false,
      () => player.press('Space'),
    ),
};
