import { autoplay } from '../../../src/games/flappy-dodo/autoplay.ts';
import type { State } from '../../../src/games/flappy-dodo/sim.ts';
import type { Done, Pilot, Player } from '../player.ts';

/** Steps between reading the state and the flap landing: about one drawn frame. */
const LAG = 1;

const fly = (player: Player<State>, done: Done<State>, flap: () => Promise<void>) =>
  player.loop(done, async (state) => {
    if (autoplay(state, LAG).flap) await flap();
  });

export const pilot: Pilot<State> = {
  score: (state) => state.score,
  scored: (state) => state.score > 0,

  play: (player, done) => fly(player, done, () => player.press('Space')),
  touch: (player, done) => fly(player, done, () => player.tap(190, 420)),

  /** Hands off: the ground is less than a second away. */
  finish: (player) =>
    player.loop(
      () => false,
      () => {},
    ),
};
