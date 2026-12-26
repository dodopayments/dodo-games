import { plan } from '../../../src/games/snake-game-dodo/autoplay.ts';
import type { State, Turn } from '../../../src/games/snake-game-dodo/sim.ts';
import type { Done, Pilot, Player } from '../player.ts';

const KEY: Record<Turn, string> = {
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
};

/** Decides once per cell, as soon as the head has moved into it, which leaves a whole step for the key to arrive. */
function steer(player: Player<State>, done: Done<State>, turn: (turns: Turn[]) => Promise<void>) {
  let decided = -1;
  return player.loop(done, async (state) => {
    if (state.steps === decided || state.turns.length > 0) return;
    decided = state.steps;
    const turns = plan(state);
    if (turns.length > 0) await turn(turns);
  });
}

export const pilot: Pilot<State> = {
  score: (state) => state.score,
  scored: (state) => state.payments > 0,

  play: (player, done) =>
    steer(player, done, async (turns) => {
      for (const turn of turns) await player.press(KEY[turn]);
    }),

  /** Swipes, and keeps the finger down for a second turn. */
  touch: (player, done) =>
    steer(player, done, async (turns) => {
      let x = 195;
      let y = 420;
      await player.touchStart(x, y);
      for (const turn of turns) {
        x += turn === 'left' ? -40 : turn === 'right' ? 40 : 0;
        y += turn === 'up' ? -40 : turn === 'down' ? 40 : 0;
        await player.touchMove(x, y);
      }
      await player.touchEnd();
    }),

  /** Straight on until something stops it: the wall is never more than 20 cells away. */
  finish: (player) =>
    player.loop(
      () => false,
      () => {},
    ),
};
