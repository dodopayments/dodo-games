import { choose } from '../../../src/games/fraud-whacker-dodo/autoplay.ts';
import type { State } from '../../../src/games/fraud-whacker-dodo/sim.ts';
import type { Pilot } from '../player.ts';

export const pilot: Pilot<State> = {
  score: (state) => state.score,
  // Legit payments that leave by themselves also pay a little, so the score alone does not prove a whack.
  scored: (state) => state.blocked > 0,

  play: (player, done) =>
    player.loop(done, async (state) => {
      const hole = choose(state);
      if (hole < 0) return;
      const { x, y } = await player.target(hole);
      await player.page.mouse.move(x, y, { steps: 3 });
      await player.page.mouse.down();
      await player.page.mouse.up();
    }),

  touch: (player, done) =>
    player.loop(done, async (state) => {
      const hole = choose(state);
      if (hole < 0) return;
      const { x, y } = await player.target(hole);
      await player.tap(x, y);
    }),

  /** Three chargebacks have to go off, so the quickest way out is to stop whacking. */
  finish: (player) =>
    player.loop(
      () => false,
      () => {},
    ),
};
