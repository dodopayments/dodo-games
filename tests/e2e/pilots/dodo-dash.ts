import { autoplay } from '../../../src/games/dodo-dash/autoplay.ts';
import type { State } from '../../../src/games/dodo-dash/sim.ts';
import type { Pilot } from '../player.ts';

export const pilot: Pilot<State> = {
  score: (state) => Math.floor(state.score),
  scored: (state) => state.coins > 0,
  overFields: ['distance', 'coins'],

  play: (player, done) =>
    player.loop(done, async (state) => {
      const plan = autoplay(state);
      await player.hold('ArrowDown', plan.duck);
      if (plan.jumps > 0) await player.hold('Space', false);
      await player.hold('Space', plan.jumps > 0 || plan.jumpHeld);
    }),

  async touch(player, done) {
    const x = 180;
    const y = 300;
    let down = false;
    await player.loop(done, async (state) => {
      const plan = autoplay(state);
      const wanted = plan.jumps > 0 || plan.jumpHeld || plan.duck;
      if (wanted === down) return;
      down = wanted;
      if (!wanted) return player.touchEnd();
      await player.touchStart(x, y);
      if (plan.duck) await player.touchMove(x, y + 60);
    });
    if (down) await player.touchEnd();
  },

  finish: (player) =>
    player.loop(
      () => false,
      () => {},
    ),
};
