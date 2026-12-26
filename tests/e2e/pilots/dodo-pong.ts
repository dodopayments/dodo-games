import { autoplay } from '../../../src/games/dodo-pong/autoplay.ts';
import { COURT_W, type State } from '../../../src/games/dodo-pong/sim.ts';
import type { Pilot, Player } from '../player.ts';

/** Spot on screen, level with the paddle, that steers it where the player logic wants it. */
async function aimOnScreen(player: Player<State>, state: State) {
  const [left, right] = await Promise.all([player.target(0), player.target(1)]);
  return { x: left.x + ((autoplay(state).aim ?? 0) / COURT_W) * (right.x - left.x), y: left.y };
}

export const pilot: Pilot<State> = {
  score: (state) => state.player.score,
  scored: (state) => state.player.score > 0,
  mode: 'Growth',
  overFields: ['difficulty', 'ai_score'],

  play: (player, done) =>
    player.loop(done, async (state) => {
      const { x, y } = await aimOnScreen(player, state);
      await player.page.mouse.move(x, y);
    }),

  async touch(player, done) {
    let down = false;
    await player.loop(done, async (state) => {
      const { x, y } = await aimOnScreen(player, state);
      await (down ? player.touchMove(x, y) : player.touchStart(x, y));
      down = true;
    });
    if (down) await player.touchEnd();
  },

  /** Waits in whichever corner the ball is not heading for. */
  finish: (player) =>
    player.loop(
      () => false,
      async (state) => {
        const left = (state.balls[0]?.vx ?? 0) >= 0;
        await player.hold(left ? 'ArrowRight' : 'ArrowLeft', false);
        await player.hold(left ? 'ArrowLeft' : 'ArrowRight', true);
      },
    ),
};
