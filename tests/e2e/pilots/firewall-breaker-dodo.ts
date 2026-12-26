import { createPlayer, nextLanding } from '../../../src/games/firewall-breaker-dodo/autoplay.ts';
import { COURT, type State } from '../../../src/games/firewall-breaker-dodo/sim.ts';
import type { Done, Pilot, Player } from '../player.ts';

type Lane = { left: { x: number; y: number }; right: { x: number; y: number } };

/** Both ends of the line the paddle runs on, on screen. */
async function lane(player: Player<State>): Promise<Lane> {
  return { left: await player.target(0), right: await player.target(1) };
}

/** Screen position over a spot on the lane, a hand's speed away from the last one at most. */
function hand(ends: Lane, reach: number) {
  const { left, right } = ends;
  const perUnit = (right.x - left.x) / COURT.w;
  let x = (left.x + right.x) / 2;
  return (court: number) => {
    const wanted = left.x + court * perUnit;
    x += Math.max(-reach * perUnit, Math.min(reach * perUnit, wanted - x));
    return x;
  };
}

/** The camera glides into place when a run starts, so the lane is only read once it has settled. */
async function settledLane(player: Player<State>): Promise<Lane> {
  let ends = await lane(player);
  for (;;) {
    await player.look();
    const next = await lane(player);
    if (Math.abs(next.left.x - ends.left.x) + Math.abs(next.left.y - ends.left.y) < 0.2) return next;
    ends = next;
  }
}

async function follow(
  player: Player<State>,
  done: Done<State>,
  move: (x: number, y: number) => Promise<void>,
): Promise<void> {
  const ends = await settledLane(player);
  const to = hand(ends, 0.55);
  const wantedX = createPlayer();
  await player.loop(done, (state) => move(to(wantedX(state)), ends.left.y));
}

export const pilot: Pilot<State> = {
  score: (state) => state.score,
  scored: (state) => state.score > 0,
  overFields: ['level', 'best_combo'],

  play: (player, done) => follow(player, done, (x, y) => player.page.mouse.move(x, y + 20)),

  async touch(player, done) {
    let down = false;
    await follow(player, done, async (x, y) => {
      if (down) return player.touchMove(x, y + 24);
      down = true;
      await player.touchStart(x, y + 24);
    });
    if (down) await player.touchEnd();
  },

  /** Steps out of the way of every ball. */
  finish: (player) =>
    player.loop(
      () => false,
      async (state) => {
        const landing = nextLanding(state);
        if (!landing) return;
        const goLeft = landing.x > COURT.w / 2;
        await player.hold('ArrowLeft', goLeft);
        await player.hold('ArrowRight', !goLeft);
      },
    ),
};
